import { BadGatewayException, BadRequestException, GatewayTimeoutException, Injectable, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios, { AxiosInstance } from 'axios';
import { v4 as uuidv4 } from 'uuid';

// Import shared types
import type {
  KeystrokeSequence,
  KeystrokeProfile,
  ProcessorResponse,
  ProcessorPayload,
  ProcessorResult,
  EnrollPayload,
  VerifyPayload,
  AnalyzePayload,
  UpdateProfilePayload,
  EnrollResult,
  VerifyResult,
  AnalyzeResult,
  UpdateProfileResult,
} from '@keystroke-auth/shared';

const processorRoutes = {
  analyze: '/api/v1/analyze',
  enroll: '/api/v1/enroll',
  verify: '/api/v1/verify',
  update_profile: '/api/v1/profile/update',
} satisfies Record<ProcessorPayload['type'], string>;

@Injectable()
export class ProcessorService implements OnModuleInit {
  private client: AxiosInstance;
  private baseUrl: string;

  constructor(private configService: ConfigService) {
    this.baseUrl = this.configService.get<string>('PROCESSOR_URL') || 'http://localhost:8081';
    this.client = axios.create({
      baseURL: this.baseUrl,
      timeout: 30000,
      headers: {
        'Content-Type': 'application/json',
      },
    });

    // Request/response interceptors for logging
    this.client.interceptors.request.use((config) => {
      console.log(`[Processor] ${config.method?.toUpperCase()} ${config.url}`);
      return config;
    });

    this.client.interceptors.response.use(
      (response) => response,
      (error) => {
        console.error('[Processor] Request failed:', error.response?.status ?? error.code);
        return Promise.reject(error);
      },
    );
  }

  async onModuleInit() {
    // Wait for processor to be ready
    await this.waitForReady();
  }

  private async waitForReady(maxRetries = 30, delay = 1000): Promise<void> {
    for (let i = 0; i < maxRetries; i++) {
      try {
        if (!await this.healthCheck()) throw new Error('Processor is not ready');
        console.log('[Processor] Connected successfully');
        return;
      } catch {
        if (i === maxRetries - 1) {
          console.warn('[Processor] Could not connect after retries, continuing anyway');
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }
  }

  private toSnakeCase(obj: any): any {
    if (Array.isArray(obj)) {
      return obj.map(v => this.toSnakeCase(v));
    }
    if (obj !== null && typeof obj === 'object') {
      const result: any = {};
      for (const [key, value] of Object.entries(obj)) {
        // Convert camelCase to snake_case properly
        // Handle: userId -> user_id, userID -> user_id, CPM -> cpm
        const snakeKey = key
          .replace(/([a-z0-9])([A-Z])/g, '$1_$2')  // userId -> user_Id
          .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')  // XMLParser -> XML_Parser
          .toLowerCase();  // user_Id -> user_id
        result[snakeKey] = this.toSnakeCase(value);
      }
      return result;
    }
    return obj;
  }

  private fromSnakeCase(obj: any): any {
    if (Array.isArray(obj)) {
      return obj.map(v => this.fromSnakeCase(v));
    }
    if (obj !== null && typeof obj === 'object') {
      const result: any = {};
      for (const [key, value] of Object.entries(obj)) {
        // Convert snake_case to camelCase properly
        // Split by underscore and capitalize each part after the first
        const parts = key.split('_');
        const camelKey = parts[0] + parts.slice(1).map(p => p.charAt(0).toUpperCase() + p.slice(1)).join('');
        result[camelKey] = this.fromSnakeCase(value);
      }
      return result;
    }
    return obj;
  }

  private async sendRequest<T extends ProcessorResult>(
    payload: ProcessorPayload,
  ): Promise<T> {
    const id = uuidv4();
    let rawResponse: ProcessorResponse;
    try {
      const response = await this.client.post<ProcessorResponse>(
        processorRoutes[payload.type],
        { id, ...this.toSnakeCase(payload) },
      );
      rawResponse = response.data;
    } catch (error) {
      if (!axios.isAxiosError(error)) throw error;
      if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') {
        throw new GatewayTimeoutException('Keystroke processor timed out');
      }
      if (!error.response) throw new ServiceUnavailableException('Keystroke processor unavailable');
      if ([400, 413, 422].includes(error.response.status)) {
        throw new BadRequestException('Invalid keystroke request');
      }
      throw new BadGatewayException('Keystroke processor failed');
    }
    const response: ProcessorResponse = this.fromSnakeCase(rawResponse);
    if (response?.id !== id || !response.success || response.result?.type !== payload.type) {
      throw new BadGatewayException('Invalid response from keystroke processor');
    }
    return response.result as T;
  }

  // ============================================
  // Public API
  // ============================================

  async analyzeSequence(sequence: KeystrokeSequence): Promise<AnalyzeResult> {
    return this.sendRequest<AnalyzeResult>({
      type: 'analyze',
      sequence,
    } as AnalyzePayload);
  }

  async enrollUser(userId: string, sequences: KeystrokeSequence[]): Promise<EnrollResult> {
    return this.sendRequest<EnrollResult>({
      type: 'enroll',
      userId,
      sequences,
    } as EnrollPayload);
  }

  async verifySequence(
    userId: string,
    sequence: KeystrokeSequence,
    profile: KeystrokeProfile,
    threshold: number,
  ): Promise<VerifyResult> {
    return this.sendRequest<VerifyResult>({
      type: 'verify',
      userId,
      sequence,
      profile,
      threshold,
    } as VerifyPayload);
  }

  async updateProfile(
    userId: string,
    newSequences: KeystrokeSequence[],
    currentProfile: KeystrokeProfile,
  ): Promise<UpdateProfileResult> {
    return this.sendRequest<UpdateProfileResult>({
      type: 'update_profile',
      userId,
      newSequences,
      currentProfile,
    } as UpdateProfilePayload);
  }

  // Health check
  async healthCheck(): Promise<boolean> {
    try {
      const response = await this.client.get('/health', { timeout: 1000 });
      return response.data.status === 'healthy';
    } catch {
      return false;
    }
  }
}
