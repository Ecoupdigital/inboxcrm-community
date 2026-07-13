import { useState, useEffect, ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Send, X, Mic, Square, Music } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useAudioRecorder } from "@/hooks/useAudioRecorder";
import { MicrophonePermissionDialog } from "./MicrophonePermissionDialog";
import { BrowserSupportDialog } from "./BrowserSupportDialog";

interface AudioRecorderBarChildren {
  micButton: ReactNode;
  recordingBar: ReactNode;
  audioPreview: ReactNode;
  isRecording: boolean;
  hasAudio: boolean;
  audioSupported: boolean;
}

interface AudioRecorderBarProps {
  onSendAudio: (file: File) => Promise<void>;
  disabled?: boolean;
  children: (parts: AudioRecorderBarChildren) => ReactNode;
}

export function AudioRecorderBar({ onSendAudio, disabled, children }: AudioRecorderBarProps) {
  const [showPermissionDialog, setShowPermissionDialog] = useState(false);
  const [showBrowserSupportDialog, setShowBrowserSupportDialog] = useState(false);
  const [browserErrorType, setBrowserErrorType] = useState<'BROWSER_NOT_SUPPORTED' | 'HTTPS_REQUIRED' | 'UNKNOWN'>('UNKNOWN');
  const [audioSupported, setAudioSupported] = useState(false);
  const [sendingAudio, setSendingAudio] = useState(false);
  const { toast } = useToast();
  const audioRecorder = useAudioRecorder();

  // Cleanup audio on unmount
  useEffect(() => {
    return () => {
      audioRecorder.cleanup();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Check audio support on mount
  useEffect(() => {
    const basicSupport = !!(
      navigator &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.getUserMedia === 'function' &&
      typeof MediaRecorder !== 'undefined'
    );

    if (basicSupport) {
      setAudioSupported(true);
      return;
    }

    try {
      audioRecorder.checkBrowserSupport();
      setAudioSupported(true);
    } catch (error) {
      setAudioSupported(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleStartRecording = async () => {
    try {
      await audioRecorder.startRecording();
    } catch (error) {
      if (error instanceof Error) {
        if (error.message === 'PERMISSION_DENIED') {
          setShowPermissionDialog(true);
        } else if (error.message === 'BROWSER_NOT_SUPPORTED') {
          setBrowserErrorType('BROWSER_NOT_SUPPORTED');
          setShowBrowserSupportDialog(true);
        } else if (error.message === 'HTTPS_REQUIRED') {
          setBrowserErrorType('HTTPS_REQUIRED');
          setShowBrowserSupportDialog(true);
        } else {
          setBrowserErrorType('UNKNOWN');
          setShowBrowserSupportDialog(true);
        }
      } else {
        toast({
          title: "Erro de grava\u00e7\u00e3o",
          description: "N\u00e3o foi poss\u00edvel iniciar a grava\u00e7\u00e3o.",
          variant: "destructive",
        });
      }
    }
  };

  const handleRetryRecording = async () => {
    setTimeout(async () => {
      try {
        await audioRecorder.startRecording();
        toast({
          title: "Grava\u00e7\u00e3o iniciada!",
          description: "Agora voc\u00ea pode gravar mensagens de \u00e1udio.",
          duration: 3000,
        });
      } catch (error) {
        if (error instanceof Error && error.message === 'PERMISSION_DENIED') {
          toast({
            title: "Permiss\u00e3o ainda negada",
            description: "Verifique se concedeu a permiss\u00e3o para o microfone nas configura\u00e7\u00f5es do navegador.",
            variant: "destructive",
          });
        } else {
          toast({
            title: "Erro de grava\u00e7\u00e3o",
            description: error instanceof Error ? error.message : "N\u00e3o foi poss\u00edvel iniciar a grava\u00e7\u00e3o.",
            variant: "destructive",
          });
        }
      }
    }, 500);
  };

  const handleStopRecording = () => {
    audioRecorder.stopRecording();
  };

  const handleCancelRecording = () => {
    audioRecorder.cancelRecording();
  };

  const handleSendAudio = async () => {
    if (!audioRecorder.audioBlob) return;

    setSendingAudio(true);
    try {
      const audioType = audioRecorder.audioBlob.type || 'audio/mp4';

      let extension = 'mp3';
      if (audioType.includes('ogg')) extension = 'ogg';
      else if (audioType.includes('webm')) extension = 'webm';
      else if (audioType.includes('mp4')) extension = 'mp4';

      const audioFile = new File(
        [audioRecorder.audioBlob],
        `audio-${Date.now()}.${extension}`,
        { type: audioType }
      );

      await onSendAudio(audioFile);
      audioRecorder.clearRecording();
    } catch (error) {
      toast({
        title: "Erro ao enviar \u00e1udio",
        description: "Ocorreu um erro ao enviar o \u00e1udio. Tente novamente.",
        variant: "destructive",
      });
    } finally {
      setSendingAudio(false);
    }
  };

  // Mic button element
  const micButton = (audioSupported || process.env.NODE_ENV === 'development') ? (
    <Button
      variant="outline"
      size="sm"
      onClick={handleStartRecording}
      disabled={disabled || audioRecorder.isRecording || !!audioRecorder.audioUrl}
      className={audioRecorder.isRecording ? "bg-destructive/10 border-destructive/40 text-destructive" : ""}
      aria-label={audioSupported ? "Gravar mensagem de audio" : "Gravar audio (modo debug)"}
      title={audioSupported ? "Gravar mensagem de \u00e1udio" : "Gravar \u00e1udio (modo debug)"}
    >
      <Mic className="w-4 h-4" />
      {!audioSupported && process.env.NODE_ENV === 'development' && (
        <span className="ml-1 text-xs">{"\u{1F41B}"}</span>
      )}
    </Button>
  ) : null;

  // Recording bar element
  const recordingBar = audioRecorder.isRecording ? (
    <div className="mb-3 p-4 bg-destructive/10 rounded-md border border-destructive/40">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-3 h-3 bg-destructive rounded-full animate-pulse"></div>
          <div className="flex flex-col">
            <span className="text-sm font-medium text-destructive">
              Gravando \u00e1udio...
            </span>
            <span className="text-xs font-mono tabular-nums text-destructive/80">
              {audioRecorder.formattedTime}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={handleCancelRecording}
            className="h-8 text-destructive border-destructive/40 hover:bg-destructive/10"
          >
            <X className="w-4 h-4" />
            Cancelar
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={handleStopRecording}
            className="h-8 text-destructive border-destructive/40 hover:bg-destructive/10"
          >
            <Square className="w-4 h-4" />
            Parar
          </Button>
        </div>
      </div>
    </div>
  ) : null;

  // Audio preview element
  const audioPreview = (audioRecorder.audioUrl && !audioRecorder.isRecording) ? (
    <div className="mb-3 p-3 bg-success/10 rounded-md border border-success/40">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 bg-success/20 rounded flex items-center justify-center">
            <Music className="w-6 h-6 text-success" />
          </div>
          <div className="flex-1">
            <p className="text-sm font-medium text-success">
              \u00c1udio gravado
            </p>
            <p className="text-xs font-mono tabular-nums text-success/80">
              Dura\u00e7\u00e3o: {audioRecorder.formattedTime}
            </p>
            <audio
              controls
              src={audioRecorder.audioUrl}
              className="mt-2 w-full h-8"
              style={{ maxWidth: '200px' }}
            />
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={audioRecorder.clearRecording}
            className="h-8"
          >
            <X className="w-4 h-4" />
          </Button>
          <Button
            size="sm"
            onClick={handleSendAudio}
            disabled={sendingAudio}
            className="h-8"
          >
            <Send className="w-4 h-4" />
            Enviar
          </Button>
        </div>
      </div>
    </div>
  ) : null;

  return (
    <>
      {children({
        micButton,
        recordingBar,
        audioPreview,
        isRecording: audioRecorder.isRecording,
        hasAudio: !!audioRecorder.audioUrl,
        audioSupported,
      })}

      {/* Permission dialog */}
      <MicrophonePermissionDialog
        open={showPermissionDialog}
        onOpenChange={setShowPermissionDialog}
        onRetry={handleRetryRecording}
      />

      {/* Browser support dialog */}
      <BrowserSupportDialog
        open={showBrowserSupportDialog}
        onOpenChange={setShowBrowserSupportDialog}
        errorType={browserErrorType}
      />
    </>
  );
}
