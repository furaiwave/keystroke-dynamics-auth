import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { KeystrokeEvent, KeystrokeSequence } from '@keystroke-auth/shared';
import { generateId } from '@/lib/utils';

interface RecorderOptions {
  targetText: string;
  onSequenceComplete?: (sequence: KeystrokeSequence) => void;
}

export function useKeystrokeRecorder({ targetText, onSequenceComplete }: RecorderOptions) {
  const [isRecording, setIsRecording] = useState(false);
  const [typedText, setTypedText] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const sample = useRef<{
    target: string;
    text: string;
    startTime: number;
    id: string;
    events: KeystrokeEvent[];
    pressed: Set<string>;
  } | null>(null);

  useEffect(() => {
    if (isRecording) inputRef.current?.focus();
  }, [isRecording]);

  const startRecording = useCallback(() => {
    sample.current = {
      target: targetText, text: '', startTime: Date.now(),
      id: generateId(), events: [], pressed: new Set(),
    };
    setTypedText('');
    setIsRecording(true);
  }, [targetText]);

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    const current = sample.current;
    if (!current || event.ctrlKey || event.metaKey || event.altKey || event.nativeEvent.isComposing) return;
    const { key, code } = event;
    if (key !== 'Backspace' && key.length !== 1) return;
    event.preventDefault();
    const identity = code || key;
    if (event.repeat || current.pressed.has(identity)) return;

    current.pressed.add(identity);
    current.events.push({ key, code, type: 'keydown', timestamp: Date.now() });
    current.text = key === 'Backspace' ? current.text.slice(0, -1) : current.text + key;
    setTypedText(current.text);
  }

  function handleKeyUp({ key, code }: KeyboardEvent<HTMLInputElement>) {
    const current = sample.current;
    if (!current?.pressed.delete(code || key)) return;
    current.events.push({ key, code, type: 'keyup', timestamp: Date.now() });
  }

  function stopRecording(): KeystrokeSequence | null {
    const current = sample.current;
    if (!current) return null;
    sample.current = null;
    setIsRecording(false);
    const sequence: KeystrokeSequence = {
      userId: '',
      sessionId: current.id,
      typedText: current.text,
      targetText: current.target,
      events: current.events,
      timings: [],
      startTime: current.startTime,
      endTime: Date.now(),
      metadata: {
        userAgent: navigator.userAgent,
        screenResolution: screen.width + 'x' + screen.height,
        keyboardLayout: navigator.language,
        deviceType: /Mobi|Android/i.test(navigator.userAgent) ? 'mobile' : 'desktop',
        inputType: 'text',
      },
    };
    onSequenceComplete?.(sequence);
    return sequence;
  }

  const reset = useCallback(() => {
    sample.current = null;
    setIsRecording(false);
    setTypedText('');
  }, []);

  const progress = targetText ? Math.min(100, typedText.length / targetText.length * 100) : 0;
  return { inputRef, isRecording, typedText, progress, startRecording, stopRecording, handleKeyDown, handleKeyUp, reset };
}
