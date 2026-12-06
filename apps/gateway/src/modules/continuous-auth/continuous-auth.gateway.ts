import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  OnGatewayConnection,
  OnGatewayInit,
  OnGatewayDisconnect,
  ConnectedSocket,
  MessageBody,
} from '@nestjs/websockets';
import { Namespace, Socket } from 'socket.io';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface';
import { AuthService } from '../auth/auth.service';
import { JwtService } from '@nestjs/jwt';
import { ContinuousAuthService } from './continuous-auth.service';
import { KeystrokeService } from '../keystroke/keystroke.service';
import type { KeystrokeSequence, AuthStage, ContinuousAuthConfig } from '@keystroke-auth/shared';

interface AuthenticatedSocket extends Socket {
  userId?: string;
  sessionId?: string;
}

@WebSocketGateway({
  cors: {
    origin: process.env.FRONTEND_URL || 'http://localhost:5173',
    credentials: true,
  },
  namespace: '/keystroke',
})
export class ContinuousAuthGateway implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server: Namespace;

  private connectedClients = new Map<string, AuthenticatedSocket>();

  constructor(
    private jwtService: JwtService,
    private authService: AuthService,
    private continuousAuthService: ContinuousAuthService,
    private keystrokeService: KeystrokeService,
  ) {}

  afterInit(namespace: Namespace) {
    namespace.use(async (client: AuthenticatedSocket, next) => {
      try {
        const token = client.handshake.auth?.token || client.handshake.query?.token;
        if (typeof token !== 'string') return next(new Error('Authentication required'));
        const payload = this.jwtService.verify<JwtPayload>(token);
        await this.authService.validateUser(payload.sub);
        client.userId = payload.sub;
        next();
      } catch {
        next(new Error('Authentication failed'));
      }
    });
  }

  async handleConnection(client: AuthenticatedSocket) {
    if (!client.userId) return;
    this.connectedClients.set(client.id, client);
    await client.join(`user:${client.userId}`);
    try {
      const active = await this.continuousAuthService.getCurrentSession(client.userId);
      if (active && !client.sessionId && client.connected) {
        client.sessionId = active.id;
        await client.join(`session:${active.id}`);
        client.emit('continuous:status', { sessionId: active.id, status: active.status, riskScore: active.riskScore });
        client.emit('continuous:session', active);
      }
    } catch {
      client.disconnect();
    }
  }

  @SubscribeMessage('continuous:sync')
  async handleContinuousSync(@ConnectedSocket() client: AuthenticatedSocket) {
    if (!client.userId) return { success: false };
    const session = await this.continuousAuthService.getCurrentSession(client.userId);
    return { success: true, session };
  }

  handleDisconnect(client: AuthenticatedSocket) {
    this.connectedClients.delete(client.id);
    console.log(`[WS] Client disconnected: ${client.id}`);
  }

  @SubscribeMessage('auth:start')
  async handleAuthStart(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() data: { stage: AuthStage; challengeText?: string },
  ) {
    if (!client.userId) return { error: 'Not authenticated' };

    try {
      // For enrollment, start enrollment session
      if (data.stage === 'enrollment') {
        const session = await this.keystrokeService.startEnrollment(client.userId);
        return { success: true, session };
      }

      // For verification, just acknowledge
      return { success: true, message: 'Ready for keystrokes' };
    } catch (error) {
      return { error: error.message };
    }
  }

  @SubscribeMessage('auth:keystroke')
  async handleAuthKeystroke(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() data: { sequenceId: string; event: any },
  ) {
    // Keystrokes are buffered on client, this is for real-time feedback
    // We don't process individual keystrokes here
    return { received: true };
  }

  @SubscribeMessage('auth:end')
  async handleAuthEnd(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() data: { sequenceId: string; typedText: string; stage: AuthStage; challengeText?: string },
  ) {
    if (!client.userId) return { error: 'Not authenticated' };

    // The full sequence should be sent via HTTP for verification
    // This is just acknowledgment
    return { success: true, message: 'Sequence received, verify via HTTP' };
  }

  @SubscribeMessage('continuous:start')
  async handleContinuousStart(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() config?: Partial<ContinuousAuthConfig>,
  ) {
    if (!client.userId) return { error: 'Not authenticated' };

    try {
      const session = await this.continuousAuthService.startSession(client.userId, config);
      if (client.sessionId) await client.leave(`session:${client.sessionId}`);
      client.sessionId = session.id;
      await client.join(`session:${session.id}`);
      this.server.to(`user:${client.userId}`).emit('continuous:session', session);
      
      return { success: true, session };
    } catch (error) {
      return { error: error.message };
    }
  }

  @SubscribeMessage('continuous:stop')
  async handleContinuousStop(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() data: { sessionId: string },
  ) {
    if (!client.userId) return { error: 'Not authenticated' };

    try {
      await this.continuousAuthService.stopSession(data.sessionId, client.userId);
      client.leave(`session:${data.sessionId}`);
      if (client.sessionId === data.sessionId) client.sessionId = undefined;
      const current = await this.continuousAuthService.getCurrentSession(client.userId);
      this.server.to(`user:${client.userId}`).emit('continuous:session', current);
      
      return { success: true };
    } catch (error) {
      return { error: error.message };
    }
  }

  @SubscribeMessage('continuous:keystroke')
  async handleContinuousKeystroke(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() data: { sessionId: string; sequence: KeystrokeSequence },
  ) {
    if (!client.userId) return { error: 'Not authenticated' };

    try {
      const result = await this.continuousAuthService.processKeystroke(data.sessionId, data.sequence, client.userId);
      if (result.duplicate) return { success: true };
      if (['active', 'challenged', 'suspended'].includes(result.session.status)) {
        this.server.to(`user:${client.userId}`).emit('continuous:session', result.session);
      }
      
      // Send verification result to client
      this.server.to(`session:${data.sessionId}`).emit('continuous:verification', result.verification);
      this.server.to(`session:${data.sessionId}`).emit('continuous:status', {
        sessionId: data.sessionId,
        status: result.session.status,
        riskScore: result.session.riskScore,
      });

      // Check for alerts
      if (result.session.status === 'challenged' || result.session.status === 'suspended') {
        const critical = result.session.status === 'suspended';
        this.server.to(`user:${client.userId}`).emit('continuous:alert', {
          sessionId: data.sessionId,
          level: critical ? 'critical' : 'warning',
          message: `Risk score elevated: ${(result.session.riskScore * 100).toFixed(0)}%`,
          actionRequired: critical,
        });
      }

      return { success: true };
    } catch (error) {
      return { error: error.message };
    }
  }

  @SubscribeMessage('profile:get')
  async handleProfileGet(@ConnectedSocket() client: AuthenticatedSocket) {
    if (!client.userId) return { error: 'Not authenticated' };

    const profile = await this.keystrokeService.getProfile(client.userId);
    return { profile };
  }

  // Broadcast methods for server-initiated events
  broadcastToUser(userId: string, event: string, data: any) {
    this.server.to(`user:${userId}`).emit(event, data);
  }

  broadcastToSession(sessionId: string, event: string, data: any) {
    this.server.to(`session:${sessionId}`).emit(event, data);
  }
}
