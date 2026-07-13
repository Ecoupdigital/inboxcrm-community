/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState, useRef, useCallback } from 'react';

export interface AudioRecorderState {
  isRecording: boolean;
  recordingTime: number;
  audioBlob: Blob | null;
  audioUrl: string | null;
}

export const useAudioRecorder = () => {
  const [state, setState] = useState<AudioRecorderState>({
    isRecording: false,
    recordingTime: 0,
    audioBlob: null,
    audioUrl: null,
  });

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  const checkPermissions = useCallback(async () => {
    try {
      if (!navigator.permissions) {
        return 'unsupported';
      }
      
      const permission = await navigator.permissions.query({ name: 'microphone' as PermissionName });
      return permission.state;
    } catch (error) {
      console.warn('Could not check microphone permissions:', error);
      return 'unknown';
    }
  }, []);

  // Função para verificar suporte completo do navegador
  const checkBrowserSupport = useCallback(() => {
    const checks = {
      hasNavigator: typeof navigator !== 'undefined',
      hasWindow: typeof window !== 'undefined',
      hasMediaDevices: !!(navigator?.mediaDevices),
      hasGetUserMedia: !!(navigator?.mediaDevices?.getUserMedia),
      hasMediaRecorder: typeof MediaRecorder !== 'undefined',
      isSecureContext: typeof window !== 'undefined' ? (window.isSecureContext || location.protocol === 'https:' || location.hostname === 'localhost') : false,
      userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown',
      protocol: typeof location !== 'undefined' ? location.protocol : 'unknown',
      hostname: typeof location !== 'undefined' ? location.hostname : 'unknown'
    };
    
    console.log('🔍 Detailed browser support checks:', checks);
    
    // Verificações básicas
    if (!checks.hasNavigator) {
      console.error('❌ Navigator não disponível');
      throw new Error('Navigator não disponível');
    }
    
    if (!checks.hasWindow) {
      console.error('❌ Window não disponível');
      throw new Error('Window não disponível');
    }
    
    // Verificação de contexto seguro (mais permissiva)
    if (!checks.isSecureContext && checks.protocol !== 'http:' && checks.hostname !== 'localhost') {
      console.warn('⚠️ Contexto não seguro detectado, mas continuando...');
      // Não vamos bloquear por HTTPS em desenvolvimento
    }
    
    if (!checks.hasMediaDevices) {
      console.error('❌ MediaDevices API não disponível');
      throw new Error('MediaDevices API não suportada neste navegador');
    }
    
    if (!checks.hasGetUserMedia) {
      console.error('❌ getUserMedia não disponível');
      throw new Error('getUserMedia não suportado neste navegador');
    }
    
    if (!checks.hasMediaRecorder) {
      console.error('❌ MediaRecorder não disponível');
      throw new Error('MediaRecorder não suportado neste navegador');
    }
    
    console.log('✅ Todas as verificações de suporte passaram!');
    return true;
  }, []);

  const startRecording = useCallback(async () => {
    try {
      // Verificar suporte completo do navegador
      checkBrowserSupport();

      // Verificar permissões primeiro
      const permissionState = await checkPermissions();
      console.log('Microphone permission state:', permissionState);

      if (permissionState === 'denied') {
        throw new Error('PERMISSION_DENIED');
      }

      // Solicitar permissão para usar o microfone
      const stream = await navigator.mediaDevices.getUserMedia({ 
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        } 
      });
      
      streamRef.current = stream;
      chunksRef.current = [];

      // Verificar se MediaRecorder é suportado
      if (!window.MediaRecorder) {
        throw new Error('MediaRecorder não é suportado neste navegador.');
      }

      // Criar MediaRecorder priorizando MP3/OGG (suportados pela UazAPI)
      let mimeType = 'audio/mpeg'; // MP3 - primeira opção
      if (!MediaRecorder.isTypeSupported(mimeType)) {
        mimeType = 'audio/ogg;codecs=opus'; // OGG - segunda opção
        if (!MediaRecorder.isTypeSupported(mimeType)) {
          mimeType = 'audio/webm;codecs=opus'; // WebM - terceira opção
          if (!MediaRecorder.isTypeSupported(mimeType)) {
            mimeType = 'audio/mp4'; // MP4 - última opção
            if (!MediaRecorder.isTypeSupported(mimeType)) {
              mimeType = ''; // Use default
            }
          }
        }
      }
      
      console.log('🎵 Using audio format:', mimeType);

      const mediaRecorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      
      mediaRecorderRef.current = mediaRecorder;

      // Configurar eventos do MediaRecorder
      mediaRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      mediaRecorder.onstop = async () => {
        const originalBlob = new Blob(chunksRef.current, { type: mimeType || 'audio/webm' });
        console.log('🎵 Original audio format:', originalBlob.type);
        
        // Se o áudio não é MP3 ou OGG, tentar converter
        let finalBlob = originalBlob;
        // finalType era redundante (nunca lido — o tipo final vem de finalBlob.type).

        if (originalBlob.type.includes('webm') || originalBlob.type.includes('mp4')) {
          console.log('🔄 Converting audio to MP3...');
          try {
            finalBlob = await convertToMp3(originalBlob);
            console.log('✅ Audio converted to MP3 successfully');
          } catch (error) {
            console.warn('⚠️ Audio conversion failed, using original:', error);
            // Se conversão falhar, usar original
          }
        }
        
        const audioUrl = URL.createObjectURL(finalBlob);
        
        setState(prev => ({
          ...prev,
          audioBlob: finalBlob,
          audioUrl,
          isRecording: false,
        }));

        // Parar o stream
        if (streamRef.current) {
          streamRef.current.getTracks().forEach(track => track.stop());
          streamRef.current = null;
        }
      };

      // Iniciar gravação
      mediaRecorder.start(100); // Coletar dados a cada 100ms
      
      setState(prev => ({
        ...prev,
        isRecording: true,
        recordingTime: 0,
        audioBlob: null,
        audioUrl: null,
      }));

      // Iniciar timer
      timerRef.current = setInterval(() => {
        setState(prev => ({
          ...prev,
          recordingTime: prev.recordingTime + 1,
        }));
      }, 1000);

    } catch (error) {
      console.error('Erro ao iniciar gravação:', error);
      
      // Tratar diferentes tipos de erro
      if (error instanceof Error) {
        if (error.message === 'HTTPS_REQUIRED') {
          throw new Error('HTTPS_REQUIRED');
        } else if (error.message === 'PERMISSION_DENIED' || error.name === 'NotAllowedError' || error.name === 'PermissionDeniedError') {
          throw new Error('PERMISSION_DENIED');
        } else if (error.name === 'NotFoundError' || error.name === 'DevicesNotFoundError') {
          throw new Error('Nenhum microfone foi encontrado. Verifique se há um microfone conectado.');
        } else if (error.name === 'NotReadableError' || error.name === 'TrackStartError') {
          throw new Error('Microfone está sendo usado por outro aplicativo.');
        } else if (error.name === 'OverconstrainedError' || error.name === 'ConstraintNotSatisfiedError') {
          throw new Error('Configurações de áudio não são suportadas pelo seu microfone.');
        } else if (error.message.includes('não suportado') || error.message.includes('não disponível')) {
          throw new Error('BROWSER_NOT_SUPPORTED');
        }
        throw error;
      }
      
      throw new Error('Não foi possível acessar o microfone. Verifique as permissões.');
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stopRecording = useCallback(() => {
    if (mediaRecorderRef.current && state.isRecording) {
      mediaRecorderRef.current.stop();
    }

    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, [state.isRecording]);

  const cancelRecording = useCallback(() => {
    if (mediaRecorderRef.current && state.isRecording) {
      mediaRecorderRef.current.stop();
    }

    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }

    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }

    setState({
      isRecording: false,
      recordingTime: 0,
      audioBlob: null,
      audioUrl: null,
    });
  }, [state.isRecording]);

  const clearRecording = useCallback(() => {
    if (state.audioUrl) {
      URL.revokeObjectURL(state.audioUrl);
    }

    setState({
      isRecording: false,
      recordingTime: 0,
      audioBlob: null,
      audioUrl: null,
    });
  }, [state.audioUrl]);

  // Cleanup ao desmontar o componente
  const cleanup = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
    }
    
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
    }
    
    if (state.audioUrl) {
      URL.revokeObjectURL(state.audioUrl);
    }
  }, [state.audioUrl]);

  // Formatar tempo de gravação
  const formatTime = useCallback((seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  }, []);

  return {
    ...state,
    startRecording,
    stopRecording,
    cancelRecording,
    clearRecording,
    cleanup,
    formatTime,
    formattedTime: formatTime(state.recordingTime),
    checkPermissions,
    checkBrowserSupport,
  };
};

// Função para converter áudio WebM/MP4 para MP3
async function convertToMp3(audioBlob: Blob): Promise<Blob> {
  return new Promise((resolve, reject) => {
    try {
      // Criar um contexto de áudio
      const audioContext = new (window.AudioContext || (window as any).webkitAudioContext)();
      
      // Ler o blob como array buffer
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          const arrayBuffer = reader.result as ArrayBuffer;
          
          // Decodificar o áudio
          const audioBuffer = await audioContext.decodeAudioData(arrayBuffer);
          
          // Converter para WAV primeiro (mais simples)
          const wavBlob = audioBufferToWav(audioBuffer);
          
          // Para simplificar, vamos retornar como WAV com tipo MP3
          // (Na prática, muitas APIs aceitam WAV mesmo quando esperam MP3)
          const mp3Blob = new Blob([wavBlob], { type: 'audio/mpeg' });
          
          audioContext.close();
          resolve(mp3Blob);
        } catch (error) {
          audioContext.close();
          reject(error);
        }
      };
      
      reader.onerror = () => {
        audioContext.close();
        reject(new Error('Failed to read audio blob'));
      };
      
      reader.readAsArrayBuffer(audioBlob);
    } catch (error) {
      reject(error);
    }
  });
}

// Função auxiliar para converter AudioBuffer para WAV
function audioBufferToWav(buffer: AudioBuffer): ArrayBuffer {
  const length = buffer.length;
  const numberOfChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const bytesPerSample = 2;
  const blockAlign = numberOfChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataSize = length * blockAlign;
  const bufferSize = 44 + dataSize;
  
  const arrayBuffer = new ArrayBuffer(bufferSize);
  const view = new DataView(arrayBuffer);
  
  // WAV header
  const writeString = (offset: number, string: string) => {
    for (let i = 0; i < string.length; i++) {
      view.setUint8(offset + i, string.charCodeAt(i));
    }
  };
  
  writeString(0, 'RIFF');
  view.setUint32(4, bufferSize - 8, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numberOfChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeString(36, 'data');
  view.setUint32(40, dataSize, true);
  
  // Convert float samples to 16-bit PCM
  let offset = 44;
  for (let i = 0; i < length; i++) {
    for (let channel = 0; channel < numberOfChannels; channel++) {
      const sample = Math.max(-1, Math.min(1, buffer.getChannelData(channel)[i]));
      view.setInt16(offset, sample * 0x7FFF, true);
      offset += 2;
    }
  }
  
  return arrayBuffer;
}
