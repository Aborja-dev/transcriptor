import React, { useState, useRef, useMemo, useEffect } from "react";
import { 
  Upload, Play, Pause, Download, Search, FileAudio, Coins, Info, Sparkles, 
  RefreshCw, Sliders, X, FileText, Check, Edit2, Volume2, Globe, Clock, UserCheck
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";

// Types for backend responses
interface TranscriptionSegment {
  speaker: string;
  timestamp: string;
  text: string;
}

interface TranscriptionResult {
  summary: string;
  speakers: string[];
  segments: TranscriptionSegment[];
}

interface TokenResponse {
  totalTokens: number;
  estimatedCostUsd: number;
}

export default function App() {
  // --- File State ---
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileDuration, setFileDuration] = useState<number | null>(null); // in seconds
  const [dragActive, setDragActive] = useState(false);
  const audioRef = useRef<HTMLAudioElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);

  // --- Parameters State ---
  const [speakerInput, setSpeakerInput] = useState("");
  const [customSpeakers, setCustomSpeakers] = useState<string[]>([]);
  const [additionalPrompt, setAdditionalPrompt] = useState("");

  // --- API State ---
  const [isCountingTokens, setIsCountingTokens] = useState(false);
  const [tokenInfo, setTokenInfo] = useState<TokenResponse | null>(null);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [loadingStep, setLoadingStep] = useState(0);
  const [completedResult, setCompletedResult] = useState<TranscriptionResult | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  
  // --- Interactive Result State ---
  const [speakerMapping, setSpeakerMapping] = useState<Record<string, string>>({});
  const [editingSpeaker, setEditingSpeaker] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedSpeakerFilter, setSelectedSpeakerFilter] = useState<string | null>(null);

  // Loading Steps Phrases
  const loadingSteps = [
    "Subiendo archivo de audio al servidor...",
    "Codificando frecuencias y espectrograma...",
    "Inyectando contexto de diarización y mapeo de hablantes...",
    "Reconociendo cambios de voces y entonaciones (Diarización)...",
    "Generando marcas de tiempo exactas...",
    "Redactando resumen ejecutivo en español..."
  ];

  // Rotate loading steps every few seconds during transcription
  useEffect(() => {
    let interval: NodeJS.Timeout;
    if (isTranscribing) {
      interval = setInterval(() => {
        setLoadingStep((prev) => (prev < loadingSteps.length - 1 ? prev + 1 : prev));
      }, 4000);
    } else {
      setLoadingStep(0);
    }
    return () => clearInterval(interval);
  }, [isTranscribing]);

  // Audio Playback Listeners
  useEffect(() => {
    const audio = audioRef.current;
    if (audio) {
      const handlePlay = () => setIsPlaying(true);
      const handlePause = () => setIsPlaying(false);
      const handleEnded = () => setIsPlaying(false);

      audio.addEventListener("play", handlePlay);
      audio.addEventListener("pause", handlePause);
      audio.addEventListener("ended", handleEnded);

      return () => {
        audio.removeEventListener("play", handlePlay);
        audio.removeEventListener("pause", handlePause);
        audio.removeEventListener("ended", handleEnded);
      };
    }
  }, [selectedFile]);

  // Clean state when unloading a file
  const handleRemoveFile = () => {
    setSelectedFile(null);
    setFileDuration(null);
    setTokenInfo(null);
    setCompletedResult(null);
    setSpeakerMapping({});
    setErrorMessage(null);
    setIsPlaying(false);
    if (audioRef.current) {
      audioRef.current.pause();
    }
  };

  // Validate the file and capture its duration
  const processFile = (file: File) => {
    if (!file.type.startsWith("audio/")) {
      setErrorMessage("Por favor, selecciona un archivo de audio válido (MP3, WAV, M4A, etc.).");
      return;
    }
    setErrorMessage(null);
    setSelectedFile(file);

    // Read Audio Duration
    const objectUrl = URL.createObjectURL(file);
    const tempAudio = new Audio(objectUrl);
    tempAudio.addEventListener("loadedmetadata", () => {
      setFileDuration(tempAudio.duration);
      URL.revokeObjectURL(objectUrl);
    });
  };

  const encodeMetadataHeader = (value: unknown) => {
    const bytes = new TextEncoder().encode(JSON.stringify(value));
    let binary = "";
    bytes.forEach((byte) => {
      binary += String.fromCharCode(byte);
    });
    return btoa(binary);
  };

  // Drag and Drop triggers
  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") {
      setDragActive(true);
    } else if (e.type === "dragleave") {
      setDragActive(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      processFile(e.dataTransfer.files[0]);
    }
  };

  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      processFile(e.target.files[0]);
    }
  };

  // Speaker Tag Control
  const handleAddSpeaker = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = speakerInput.trim();
    if (clean && !customSpeakers.includes(clean)) {
      setCustomSpeakers([...customSpeakers, clean]);
      setSpeakerInput("");
    }
  };

  const handleRemoveSpeakerTag = (name: string) => {
    setCustomSpeakers(customSpeakers.filter((s) => s !== name));
  };

  // Call exact count tokens API
  const handleCountTokens = async () => {
    if (!selectedFile) {
      setErrorMessage("Selecciona primero un archivo de audio.");
      return;
    }
    setIsCountingTokens(true);
    setErrorMessage(null);
    try {
      const response = await fetch("/api/count-tokens", {
        method: "POST",
        headers: {
          "Content-Type": "application/octet-stream",
          "X-Audio-Mime-Type": selectedFile.type,
        },
        body: selectedFile,
      });
      const data = await response.json();
      if (response.ok) {
        setTokenInfo({
          totalTokens: data.totalTokens,
          estimatedCostUsd: data.estimatedCostUsd,
        });
      } else {
        setErrorMessage(data.error || "Ocurrió un error al calcular los tokens.");
      }
    } catch (err: any) {
      setErrorMessage("No se pudo conectar con el servidor para calcular los tokens.");
    } finally {
      setIsCountingTokens(false);
    }
  };

  // Call transcription API
  const handleTranscribeAudio = async () => {
    if (!selectedFile) {
      setErrorMessage("Selecciona un archivo antes de comenzar.");
      return;
    }
    setIsTranscribing(true);
    setErrorMessage(null);
    setCompletedResult(null);

    try {
      // If we don't have token info yet, get it in the background or just proceed
      const response = await fetch("/api/transcribe", {
        method: "POST",
        headers: {
          "Content-Type": "application/octet-stream",
          "X-Audio-Mime-Type": selectedFile.type,
          "X-Custom-Speakers": encodeMetadataHeader(customSpeakers),
          "X-Additional-Prompt": encodeMetadataHeader(additionalPrompt),
        },
        body: selectedFile,
      });
      const data = await response.json();
      if (response.ok) {
        setCompletedResult(data);
        // Initialize speaker mappings to original values from API
        const initialMapping: Record<string, string> = {};
        data.speakers.forEach((spk: string) => {
          initialMapping[spk] = spk;
        });
        setSpeakerMapping(initialMapping);
      } else {
        setErrorMessage(data.error || "La transcripción falló. Asegúrate de que el formato de audio sea compatible.");
      }
    } catch (err) {
      setErrorMessage("Fallo al conectar con el servidor de análisis. Inténtalo de nuevo.");
    } finally {
      setIsTranscribing(false);
    }
  };

  // Real-time Speaker Name change handlers
  const startEditingSpeaker = (source: string) => {
    setEditingSpeaker(source);
    setEditValue(speakerMapping[source] || source);
  };

  const saveSpeakerName = (source: string) => {
    const clean = editValue.trim();
    if (clean) {
      setSpeakerMapping({
        ...speakerMapping,
        [source]: clean,
      });
    }
    setEditingSpeaker(null);
  };

  // Generate color mapping dynamically for speakers to make them highly distinctive
  const speakerColors = useMemo(() => {
    if (!completedResult) return {};
    const colors = [
      "border-indigo-500/40 bg-indigo-950/20 text-indigo-300 focus:ring-indigo-500 hover:border-indigo-500/60",
      "border-amber-500/40 bg-amber-950/20 text-amber-300 focus:ring-amber-500 hover:border-amber-500/60",
      "border-emerald-500/40 bg-emerald-950/20 text-emerald-300 focus:ring-emerald-500 hover:border-emerald-500/60",
      "border-rose-500/40 bg-rose-950/20 text-rose-300 focus:ring-rose-500 hover:border-rose-500/60",
      "border-blue-500/40 bg-blue-950/20 text-blue-300 focus:ring-blue-500 hover:border-blue-500/60",
      "border-cyan-500/40 bg-cyan-950/20 text-cyan-300 focus:ring-cyan-500 hover:border-cyan-500/60",
    ];
    const map: Record<string, string> = {};
    completedResult.speakers.forEach((speaker, i) => {
      map[speaker] = colors[i % colors.length];
    });
    return map;
  }, [completedResult]);

  // Filter & Search Dialogue Timeline
  const filteredSegments = useMemo(() => {
    if (!completedResult) return [];
    return completedResult.segments.filter((seg) => {
      // Filter by speaker
      const actualName = speakerMapping[seg.speaker] || seg.speaker;
      const matchesSpeaker = !selectedSpeakerFilter || seg.speaker === selectedSpeakerFilter || actualName === selectedSpeakerFilter;
      
      // Filter by search query
      const matchesSearch = !searchQuery || 
        seg.text.toLowerCase().includes(searchQuery.toLowerCase()) || 
        actualName.toLowerCase().includes(searchQuery.toLowerCase());

      return matchesSpeaker && matchesSearch;
    });
  }, [completedResult, speakerMapping, selectedSpeakerFilter, searchQuery]);

  // Audio Playback button
  const togglePlayAudio = () => {
    const audio = audioRef.current;
    if (audio) {
      if (isPlaying) {
        audio.pause();
      } else {
        audio.play();
      }
    }
  };

  // Create downloadable file content (.txt)
  const downloadTxtFile = () => {
    if (!completedResult) return;
    let text = `========================================================\n`;
    text += `TRANSCRIPCIÓN DETALLADA CON DIARIZACIÓN\n`;
    text += `Subido: ${selectedFile?.name || "Desconocido"}\n`;
    text += `Contexto / Resumen:\n${completedResult.summary}\n`;
    text += `========================================================\n\n`;

    completedResult.segments.forEach((seg) => {
      const resolvedName = speakerMapping[seg.speaker] || seg.speaker;
      text += `[${seg.timestamp}] ${resolvedName}:\n${seg.text}\n\n`;
    });

    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `Transcripcion_${selectedFile?.name.replace(/\.[^/.]+$/, "") || "Audio"}.txt`;
    link.click();
    URL.revokeObjectURL(url);
  };

  // Create downloadable JSON content
  const downloadJsonFile = () => {
    if (!completedResult) return;
    // Apply speaker renaming inside JSON
    const mappedResult = {
      summary: completedResult.summary,
      originalSpeakers: completedResult.speakers,
      mappedSpeakers: completedResult.speakers.map((s) => speakerMapping[s] || s),
      segments: completedResult.segments.map((seg) => ({
        originalSpeaker: seg.speaker,
        resolvedSpeaker: speakerMapping[seg.speaker] || seg.speaker,
        timestamp: seg.timestamp,
        text: seg.text,
      })),
      fileMetadata: {
        name: selectedFile?.name,
        sizeInBytes: selectedFile?.size,
        durationInSeconds: fileDuration,
        calculatedTokens: tokenInfo?.totalTokens,
      }
    };

    const blob = new Blob([JSON.stringify(mappedResult, null, 2)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `Transcripcion_${selectedFile?.name.replace(/\.[^/.]+$/, "") || "Audio"}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  // Format File Size
  const formatBytes = (bytes: number) => {
    if (bytes === 0) return "0 Bytes";
    const k = 1024;
    const sizes = ["Bytes", "KB", "MB", "GB"];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + " " + sizes[i];
  };

  // Format Duration in Minutes and Seconds
  const formatDuration = (sec: number | null) => {
    if (sec === null) return "Calculando...";
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${s < 10 ? "0" : ""}${s} min`;
  };

  return (
    <div className="min-h-screen bg-neutral-950 text-neutral-100 flex flex-col justify-between selection:bg-indigo-500/30 selection:text-white">
      {/* HEADER BAR */}
      <header className="bg-neutral-900/40 backdrop-blur-md border-b border-neutral-800/80 py-4 px-6 sticky top-0 z-10 shadow-lg">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-600 flex items-center justify-center text-white shadow-md shadow-indigo-500/20">
              <Sparkles className="w-5 h-5 text-white" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-white tracking-tight flex items-center gap-2">
                VoxScribe <span className="text-indigo-400">Pro</span>
                <span className="text-[10px] font-normal px-2 py-0.5 rounded-full bg-indigo-500/10 text-indigo-300 border border-indigo-500/20">Gemini 3.5 Flash</span>
              </h1>
              <p className="text-xs text-neutral-400">Transcriptor inteligente con separación de hablantes y conteo de tokens en tiempo real</p>
            </div>
          </div>
          
          <div className="flex items-center gap-2 text-xs bg-neutral-900 border border-neutral-800 text-neutral-400 px-3 py-1.5 rounded-lg font-mono">
            <Clock className="w-3.5 h-3.5 text-neutral-500" />
            <span>Actual: 2026-06-09</span>
          </div>
        </div>
      </header>

      {/* CORE FRAMEWORK CONTAINER */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 md:p-6 lg:p-8 space-y-8">
        
        {/* Error notification banner */}
        <AnimatePresence>
          {errorMessage && (
            <motion.div 
              initial={{ opacity: 0, y: -10 }} 
              animate={{ opacity: 1, y: 0 }} 
              exit={{ opacity: 0, y: -10 }}
              className="p-4 bg-rose-950/40 border border-rose-900/50 rounded-xl text-rose-200 text-sm flex items-start gap-3 shadow-md"
              id="error-banner"
            >
              <Info className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
              <div className="flex-1">
                <h4 className="font-semibold text-white">Ocurrió un inconveniente</h4>
                <p className="text-rose-300 mt-1">{errorMessage}</p>
              </div>
              <button onClick={() => setErrorMessage(null)} className="text-rose-400 hover:text-rose-200 p-1">
                <X className="w-4 h-4" />
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        {/* 1. SELECTION & CONFIGURATION SECTION */}
        {!isTranscribing && !completedResult && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            
            {/* COLUMN 1: DRAG & DROP FOR AUDIO FILE */}
            <div className="lg:col-span-7 flex flex-col gap-6">
              
              <div className="bg-neutral-900 border border-neutral-800 rounded-2xl p-6 shadow-xl flex flex-col justify-between min-h-[360px] relative transition-all">
                <div>
                  <h3 className="text-lg font-semibold text-white mb-2 flex items-center gap-2">
                    <FileAudio className="w-5 h-5 text-indigo-400" />
                    Subir Audio de Interés
                  </h3>
                  <p className="text-sm text-neutral-400 mb-6 font-light">Puedes agregar archivos en formato WAV, MP3, M4A, OGG o FLAC para realizar el procesamiento.</p>
                </div>

                {/* Dropzone Area */}
                {!selectedFile ? (
                  <div
                    onDragEnter={handleDrag}
                    onDragOver={handleDrag}
                    onDragLeave={handleDrag}
                    onDrop={handleDrop}
                    className={`flex-1 border-2 border-dashed rounded-xl flex flex-col items-center justify-center p-8 transition-colors text-center ${
                      dragActive
                        ? "border-indigo-500 bg-indigo-500/10"
                        : "border-neutral-800 bg-neutral-950/40 hover:bg-neutral-900/30"
                    }`}
                    id="dropzone"
                  >
                    <div className="w-12 h-12 rounded-full bg-indigo-500/10 flex items-center justify-center text-indigo-400 mb-4 shadow-sm animate-bounce">
                      <Upload className="w-6 h-6" />
                    </div>
                    <p className="text-sm font-medium text-neutral-200">Arrastra tu archivo de audio aquí</p>
                    <p className="text-xs text-neutral-500 mt-2 mb-4">o busca en el sistema de archivos</p>
                    
                    <label className="px-4 py-2 bg-neutral-800 hover:bg-neutral-700 text-neutral-200 border border-neutral-700 rounded-lg text-sm font-medium cursor-pointer shadow-sm transition-all hover:text-white">
                      Elegir Archivo
                      <input
                        type="file"
                        accept="audio/*"
                        className="hidden"
                        onChange={handleFileInput}
                      />
                    </label>
                  </div>
                ) : (
                  <div className="flex-1 flex flex-col justify-between bg-neutral-950/40 rounded-xl p-5 border border-neutral-800" id="file-card">
                    <div className="flex items-start justify-between">
                      <div className="flex items-center gap-4">
                        <div className="w-12 h-12 rounded-xl bg-indigo-500/10 flex items-center justify-center text-indigo-400">
                          <FileAudio className="w-6 h-6" />
                        </div>
                        <div>
                          <p className="text-sm font-semibold text-white line-clamp-1">{selectedFile.name}</p>
                          <p className="text-xs text-neutral-500 mt-1 font-mono">
                            {formatBytes(selectedFile.size)} &bull; {formatDuration(fileDuration)}
                          </p>
                        </div>
                      </div>
                      <button 
                        onClick={handleRemoveFile}
                        className="w-8 h-8 rounded-full bg-neutral-800 hover:bg-neutral-700 text-neutral-400 hover:text-white flex items-center justify-center transition-colors"
                        title="Eliminar archivo"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    {/* Simple Player */}
                    <div className="mt-6 p-4 bg-neutral-900 rounded-lg border border-neutral-800 flex items-center justify-between gap-4">
                      {selectedFile && (
                        <audio 
                          ref={audioRef} 
                          src={URL.createObjectURL(selectedFile)} 
                          className="hidden"
                        />
                      )}
                      
                      <div className="flex items-center gap-2.5">
                        <button
                          onClick={togglePlayAudio}
                          className="w-10 h-10 rounded-full bg-indigo-600 hover:bg-indigo-500 text-white flex items-center justify-center hover:scale-105 transition-all shadow-sm cursor-pointer"
                        >
                          {isPlaying ? <Pause className="w-4 h-4 fill-white" /> : <Play className="w-4 h-4 fill-white translate-x-0.5" />}
                        </button>
                        <div>
                          <p className="text-xs font-medium text-neutral-200">{isPlaying ? "Reproduciendo" : "Escuchar localmente"}</p>
                          <p className="text-[10px] text-neutral-500 font-mono">Pre-visualización local</p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 text-neutral-500 text-xs font-mono">
                        <Volume2 className="w-4 h-4 text-indigo-400 animate-pulse" />
                        <span>Estéreo</span>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* CARD: TOKEN PREVIEW & CALCULATION */}
              <div className="bg-neutral-900 border border-neutral-800 rounded-2xl p-6 shadow-xl flex flex-col md:flex-row items-center gap-6 justify-between transition-all">
                <div className="flex-1 space-y-1.5 text-left">
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-400 bg-amber-500/10 px-2.5 py-0.5 rounded-full border border-amber-500/25">
                    <Coins className="w-3 h-3 text-amber-400" /> Conteo de Tokens Estimados
                  </span>
                  <h4 className="text-base font-bold text-white">¿Cuánto costará la transcripción?</h4>
                  <p className="text-xs text-neutral-400 font-light leading-relaxed">
                    Antes de procesar todo el audio con Gemini, podemos consultar con exactitud el volumen de su vector para estimar el consumo detalladamente de la API.
                  </p>
                </div>

                <div className="shrink-0 w-full md:w-auto">
                  {!tokenInfo ? (
                    <button
                      onClick={handleCountTokens}
                      disabled={!selectedFile || isCountingTokens}
                      className="w-full md:w-auto px-5 py-2.5 bg-indigo-600/10 hover:bg-indigo-600/20 text-indigo-300 border border-indigo-500/20 hover:border-indigo-500/40 disabled:bg-neutral-800/40 disabled:text-neutral-600 disabled:border-transparent rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer shadow-sm"
                    >
                      {isCountingTokens ? (
                        <>
                          <RefreshCw className="w-4 h-4 animate-spin" />
                          Analizando tokens...
                        </>
                      ) : (
                        <>
                          <Coins className="w-4 h-4 text-amber-400 animate-pulse" />
                          Estimar Tokens
                        </>
                      )}
                    </button>
                  ) : (
                    <div className="p-4 bg-neutral-950 border border-neutral-800 rounded-xl space-y-2 text-center min-w-[200px]" id="token-card">
                      <div className="flex items-center gap-1.5 justify-center">
                        <span className="text-xl font-bold text-white font-mono">
                          {tokenInfo.totalTokens.toLocaleString()}
                        </span>
                        <span className="text-xs text-neutral-400 font-medium font-mono">Tokens</span>
                      </div>
                      <div className="text-[11px] text-neutral-500 flex items-center justify-center gap-1 font-mono">
                        <span>Costo estimado:</span>
                        <span className="text-indigo-400 font-semibold">${tokenInfo.estimatedCostUsd.toFixed(4)} USD</span>
                      </div>
                      <div className="w-full bg-neutral-800 h-1 rounded-full overflow-hidden mt-1">
                        <div 
                          className="bg-indigo-500 h-full rounded-full" 
                          style={{ width: `${Math.max(1, Math.min(100, (tokenInfo.totalTokens / 1_000_000) * 100))}%` }} 
                        />
                      </div>
                      <p className="text-[9px] text-neutral-500 leading-none">Uso ventana context: {((tokenInfo.totalTokens / 1_000_000) * 100).toFixed(4)}%</p>
                    </div>
                  )}
                </div>
              </div>

            </div>

            {/* COLUMN 2: PARAMETERS & ACTION BUTTON */}
            <div className="lg:col-span-5 flex flex-col gap-6">
              
              <div className="bg-neutral-900 border border-neutral-800 rounded-2xl p-6 shadow-xl space-y-6">
                <div>
                  <h3 className="text-lg font-semibold text-white mb-2 flex items-center gap-2">
                    <Sliders className="w-5 h-5 text-indigo-400" />
                    Parámetros de Entrada
                  </h3>
                  <p className="text-xs text-neutral-400 font-light">Configura sugerencias para refinar la precisión del modelo y facilitar la diarización.</p>
                </div>

                {/* SUGGESTED SPEAKERS INPUT */}
                <div className="space-y-3">
                  <label className="block text-xs font-semibold text-neutral-400 uppercase tracking-wider">
                    Sugerir Nombres de Hablantes
                  </label>
                  
                  <form onSubmit={handleAddSpeaker} className="flex gap-2">
                    <div className="relative flex-1">
                      <input
                        type="text"
                        placeholder="ej. Daniel, Valeria, Roberto"
                        value={speakerInput}
                        onChange={(e) => setSpeakerInput(e.target.value)}
                        className="w-full bg-neutral-950 border border-neutral-800 text-neutral-200 rounded-xl px-3 py-2 text-sm focus:bg-neutral-900/50 focus:outline-none focus:border-indigo-500 transition-colors"
                      />
                    </div>
                    <button
                      type="submit"
                      className="px-4 py-2 bg-indigo-600/10 hover:bg-indigo-600/20 text-indigo-300 border border-indigo-500/20 rounded-xl text-sm font-medium transition-colors cursor-pointer"
                    >
                      Añadir
                    </button>
                  </form>

                  <p className="text-[10px] text-neutral-500 leading-relaxed font-light">
                    *Al agregar nombres, Gemini intentará asociar las voces identificadas a estas identidades correspondientes en la transcripción.
                  </p>

                  <div className="flex flex-wrap gap-1.5 pt-2">
                    {customSpeakers.map((name, idx) => (
                      <span 
                        key={idx} 
                        className="inline-flex items-center gap-1 text-xs font-medium bg-neutral-850 text-neutral-300 pl-2.5 pr-1.5 py-1 rounded-full border border-neutral-800 shadow-sm"
                      >
                        {name}
                        <button 
                          type="button" 
                          onClick={() => handleRemoveSpeakerTag(name)}
                          className="w-4 h-4 rounded-full hover:bg-neutral-800 flex items-center justify-center text-neutral-500 hover:text-neutral-300"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                    {customSpeakers.length === 0 && (
                      <p className="text-xs text-neutral-500 italic">No has sugerido nombres para las voces</p>
                    )}
                  </div>
                </div>

                {/* ADDITIONAL PROMPT FOCUS */}
                <div className="space-y-3">
                  <label className="block text-xs font-semibold text-neutral-400 uppercase tracking-wider">
                    Instrucciones Adicionales (Opcional)
                  </label>
                  <textarea
                    placeholder="ej. 'Traduce directamente al inglés los resultados', 'Corrige tartamudeos', 'Destaca conceptos importantes del diálogo'."
                    rows={4}
                    value={additionalPrompt}
                    onChange={(e) => setAdditionalPrompt(e.target.value)}
                    className="w-full bg-neutral-950 border border-neutral-800 text-neutral-200 rounded-xl p-3 text-sm focus:bg-neutral-900/50 focus:outline-none focus:border-indigo-500 transition-colors resize-none"
                  />
                </div>
              </div>

              {/* ACTION TRIGGER: START TRANSCRIBING */}
              <button
                onClick={handleTranscribeAudio}
                disabled={!selectedFile || isTranscribing}
                className="w-full bg-linear-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 disabled:from-neutral-850 disabled:to-neutral-850 disabled:text-neutral-600 text-white rounded-2xl py-4 font-bold text-base shadow-xl shadow-indigo-950/20 disabled:shadow-none hover:scale-[1.01] transition-all cursor-pointer flex items-center justify-center gap-3.5"
                id="transcribe-btn"
              >
                <Sparkles className="w-5 h-5 text-indigo-200 shrink-0" />
                <span>Comenzar Transcripción</span>
              </button>

            </div>
          </div>
        )}

        {/* 2. LOADING STATE WITH ENCOURAGING STEPPERS */}
        {isTranscribing && (
          <motion.div 
            initial={{ opacity: 0, scale: 0.98 }} 
            animate={{ opacity: 1, scale: 1 }}
            className="w-full max-w-2xl mx-auto bg-neutral-900 border border-neutral-800 rounded-3xl p-8 md:p-12 text-center shadow-xl space-y-6"
            id="loading-view"
          >
            <div className="relative w-20 h-20 mx-auto">
              <div className="absolute inset-0 rounded-full border-4 border-neutral-800" />
              <div className="absolute inset-0 rounded-full border-4 border-b-indigo-500 animate-spin" />
              <div className="absolute inset-0 flex items-center justify-center text-indigo-400">
                <FileAudio className="w-8 h-8 animate-pulse" />
              </div>
            </div>

            <div className="space-y-2">
              <h3 className="text-xl font-bold text-white">Procesando audio con Inteligencia Artificial</h3>
              <p className="text-sm text-neutral-400 font-light">El tiempo estimado puede variar según el tamaño del archivo.</p>
            </div>

            {/* Stepper Status Visualizer */}
            <div className="bg-neutral-950 rounded-xl p-5 border border-neutral-800 space-y-4 text-left">
              <div className="text-xs font-semibold text-neutral-500 uppercase tracking-widest text-center">Estado del Proceso</div>
              
              <div className="space-y-3">
                {loadingSteps.map((stepMessage, index) => {
                  const isCompleted = index < loadingStep;
                  const isActive = index === loadingStep;
                  
                  return (
                    <div key={index} className="flex items-center gap-3">
                      <div className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold ${
                        isCompleted 
                          ? "bg-emerald-600 text-white" 
                          : isActive 
                            ? "bg-indigo-600 text-white animate-pulse" 
                            : "bg-neutral-800 text-neutral-500"
                      }`}>
                        {isCompleted ? <Check className="w-3 h-3" /> : index + 1}
                      </div>
                      <span className={`text-xs font-medium ${
                        isCompleted 
                          ? "text-neutral-500 line-through font-light" 
                          : isActive 
                            ? "text-white font-semibold" 
                            : "text-neutral-550 font-light"
                      }`}>
                        {stepMessage}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Light tip/quote */}
            <p className="text-xs text-neutral-400 italic max-w-md mx-auto leading-relaxed">
              &ldquo;Tip: Gemini 3.5 Flash analiza el audio de manera conversacional, percibiendo la cadencia para segmentar de forma natural qué participantes interactúan.&rdquo;
            </p>
          </motion.div>
        )}

        {/* 3. TRANSCRIPTION SUMMARY & REAL-TIME INTERACTION TIMELINE */}
        {completedResult && !isTranscribing && (
          <motion.div 
            initial={{ opacity: 0, y: 15 }} 
            animate={{ opacity: 1, y: 0 }}
            className="space-y-8"
            id="results-view"
          >
            {/* Action headers with upload resetting */}
            <div className="flex flex-col sm:flex-row items-center justify-between gap-4 bg-neutral-900 border border-neutral-800 rounded-2xl p-5 shadow-sm">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-indigo-500/10 flex items-center justify-center text-indigo-400">
                  <Check className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white">Análisis completado con éxito</h3>
                  <p className="text-xs text-neutral-400 font-light">{selectedFile?.name}</p>
                </div>
              </div>
              
              <div className="flex items-center gap-2 w-full sm:w-auto">
                <button
                  onClick={handleRemoveFile}
                  className="flex-1 sm:flex-initial px-4 py-2 bg-neutral-800 hover:bg-neutral-700 text-neutral-200 border border-neutral-700 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer transition-all"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Nuevo Audio
                </button>
              </div>
            </div>

            {/* GRID OF TRANSCRIPTION DETAILS */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
              
              {/* LEFT SIDE BAR: AUDIO SUMMARY & SPEAKERS MAPPING */}
              <div className="lg:col-span-4 flex flex-col gap-6">
                
                {/* WORK SUMMARY CARD */}
                <div className="bg-neutral-900 border border-neutral-800 rounded-2xl p-6 shadow-xl space-y-4">
                  <h4 className="font-bold text-white border-b border-neutral-800 pb-3 flex items-center gap-2 text-sm uppercase tracking-wider">
                    <Globe className="w-4 h-4 text-indigo-400" />
                    Resumen del Audio
                  </h4>
                  <p className="text-xs text-neutral-300 leading-relaxed font-light text-justify">
                    {completedResult.summary || "No se pudo generar un resumen."}
                  </p>
                </div>

                {/* EDIT/RENAME SPEAKERS CARD */}
                <div className="bg-neutral-900 border border-neutral-800 rounded-2xl p-6 shadow-xl space-y-4">
                  <h4 className="font-bold text-white border-b border-neutral-800 pb-3 flex items-center gap-2 text-sm uppercase tracking-wider">
                    <UserCheck className="w-4 h-4 text-indigo-400" />
                    Identidades de Hablantes
                  </h4>
                  <p className="text-xs text-neutral-400 font-light leading-relaxed">
                    Diferenciamos las siguientes voces. Puedes renombrarlas aquí y se actualizarán inmediatamente en la línea de tiempo y al exportar.
                  </p>

                  <div className="space-y-3 pt-2">
                    {completedResult.speakers.map((speakerId, idx) => {
                      const actualName = speakerMapping[speakerId] || speakerId;
                      const isEditing = editingSpeaker === speakerId;
                      
                      return (
                        <div key={idx} className="flex items-center justify-between gap-3 p-2.5 bg-neutral-950 border border-neutral-800 rounded-xl">
                          <div className="flex items-center gap-2 flex-1 min-w-0">
                            {/* Visual bullet representing speaker dynamically */}
                            <div className="w-3 h-3 rounded-full shrink-0 bg-indigo-500" />
                            
                            {isEditing ? (
                              <input
                                type="text"
                                value={editValue}
                                onChange={(e) => setEditValue(e.target.value)}
                                className="flex-1 bg-neutral-900 border border-neutral-750 rounded-md px-2 py-0.5 text-xs text-white focus:outline-none focus:border-indigo-500"
                                autoFocus
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") saveSpeakerName(speakerId);
                                }}
                              />
                            ) : (
                              <div className="text-xs font-semibold text-white truncate">
                                {speakerId} {actualName !== speakerId && (
                                  <span className="text-neutral-500 font-normal ml-1">({actualName})</span>
                                )}
                              </div>
                            )}
                          </div>

                          <div className="shrink-0">
                            {isEditing ? (
                              <button
                                onClick={() => saveSpeakerName(speakerId)}
                                className="w-6 h-6 rounded-md bg-emerald-600 text-white flex items-center justify-center hover:bg-emerald-500 cursor-pointer"
                              >
                                <Check className="w-3.5 h-3.5" />
                              </button>
                            ) : (
                              <button
                                onClick={() => startEditingSpeaker(speakerId)}
                                className="w-6 h-6 rounded-md hover:bg-neutral-800 text-neutral-400 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                                title="Cambiar nombre de este hablante"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

              </div>

              {/* RIGHT ACTION: TIMELINE CONVERSATION VIEW AND SEARCH */}
              <div className="lg:col-span-8 flex flex-col gap-6">
                
                {/* SEARCH AND EXPORT ACTIONS */}
                <div className="bg-neutral-900 border border-neutral-800 rounded-2xl p-6 shadow-xl space-y-6">
                  
                  {/* Top: Header with search */}
                  <div className="flex flex-col md:flex-row items-center justify-between gap-4">
                    <h4 className="text-base font-bold text-white shrink-0">Conversación de Transcripción</h4>
                    
                    {/* Search Field */}
                    <div className="relative w-full md:w-72">
                      <Search className="w-4 h-4 text-neutral-500 absolute left-3 top-3" />
                      <input
                        type="text"
                        placeholder="Buscar palabras..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="w-full bg-neutral-955 border border-neutral-800 text-neutral-200 rounded-xl pl-9 pr-8 py-2 text-xs focus:bg-neutral-950 focus:outline-none focus:border-indigo-500 transition-all font-light"
                      />
                      {searchQuery && (
                        <button 
                          onClick={() => setSearchQuery("")}
                          className="absolute right-2.5 top-2.5 text-neutral-500 hover:text-neutral-300"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Filter Badges for Speakers */}
                  <div className="flex flex-wrap items-center gap-2 border-t border-neutral-800 pt-4">
                    <span className="text-xs text-neutral-500 font-medium font-mono mr-1">Filtrar por:</span>
                    <button
                      onClick={() => setSelectedSpeakerFilter(null)}
                      className={`text-xs px-3 py-1 rounded-full border transition-all cursor-pointer ${
                        !selectedSpeakerFilter 
                          ? "bg-indigo-650 text-white border-indigo-700 shadow-md font-semibold" 
                          : "bg-neutral-950 text-neutral-400 border-neutral-800 hover:bg-neutral-900 hover:text-white"
                      }`}
                    >
                      Todos
                    </button>
                    {completedResult.speakers.map((speaker, idx) => {
                      const actualName = speakerMapping[speaker] || speaker;
                      const isSelected = selectedSpeakerFilter === speaker || selectedSpeakerFilter === actualName;
                      return (
                        <button
                          key={idx}
                          onClick={() => setSelectedSpeakerFilter(isSelected ? null : speaker)}
                          className={`text-xs px-3 py-1 rounded-full border transition-all cursor-pointer ${
                            isSelected 
                              ? "bg-indigo-600 text-white border-indigo-700 shadow-md font-semibold" 
                              : "bg-neutral-950 text-neutral-400 border-neutral-800 hover:bg-neutral-900 hover:text-white"
                          }`}
                        >
                          {actualName}
                        </button>
                      );
                    })}
                  </div>

                  {/* EXPORT OPTIONS ROW */}
                  <div className="flex flex-wrap items-center gap-3 border-t border-neutral-800 pt-4">
                    <button
                      onClick={downloadTxtFile}
                      className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-semibold flex items-center gap-2 cursor-pointer transition-all shadow-md"
                    >
                      <FileText className="w-3.5 h-3.5 text-indigo-200" />
                      Descargar Transcripción (.TXT)
                    </button>
                    
                    <button
                      onClick={downloadJsonFile}
                      className="px-4 py-2 bg-neutral-800 hover:bg-neutral-700 text-neutral-200 border border-neutral-700 rounded-xl text-xs font-semibold flex items-center gap-2 cursor-pointer transition-all shadow-sm"
                    >
                      <Download className="w-3.5 h-3.5 text-neutral-400" />
                      Descargar JSON original
                    </button>
                  </div>

                </div>

                {/* VISUAL DIALOGUE TIMELINE */}
                <div className="space-y-4" id="timeline-box">
                  {filteredSegments.length > 0 ? (
                    filteredSegments.map((seg, idx) => {
                      const resolvedName = speakerMapping[seg.speaker] || seg.speaker;
                      const speakerStyle = speakerColors[seg.speaker] || "border-neutral-800 bg-neutral-900 text-neutral-250";

                      return (
                        <div 
                          key={idx} 
                          className={`rounded-2xl border-l-[6px] border bg-neutral-900/80 border-neutral-800/65 p-5 shadow-md ${speakerStyle} transition-all`}
                        >
                          <div className="flex items-center justify-between gap-4 mb-2.5">
                            <span className="text-xs font-bold uppercase tracking-wider">{resolvedName}</span>
                            
                            {/* Timestamp Badge */}
                            <span className="inline-flex items-center gap-1 text-[10px] font-mono font-medium text-neutral-350 bg-neutral-950 px-2 py-0.5 rounded-md border border-neutral-850">
                              <Clock className="w-3 h-3 text-neutral-500" />
                              {seg.timestamp}
                            </span>
                          </div>
                          
                          <p className="text-sm font-light leading-relaxed text-neutral-200 whitespace-pre-wrap">
                            {seg.text}
                          </p>
                        </div>
                      );
                    })
                  ) : (
                    <div className="bg-neutral-900 border border-neutral-800 rounded-2xl p-12 text-center text-neutral-500 font-light">
                      <Search className="w-8 h-8 text-neutral-600 mx-auto mb-2.5 animate-bounce" />
                      <p className="text-sm">No se encontraron segmentos coincidentes para tu parámetro de búsqueda.</p>
                    </div>
                  )}
                </div>

              </div>

            </div>

          </motion.div>
        )}

      </main>

      {/* FOOTER METADATA */}
      <footer className="bg-neutral-950 border-t border-neutral-900 py-6 px-6 text-center text-neutral-500 text-xs">
        <div className="max-w-7xl mx-auto space-y-2">
          <p>© 2026 VoxScribe AI. Desarrollado con el SDK de Google GenAI y Node.js.</p>
          <p className="text-[10px] text-neutral-700 font-mono">
            ID de Applet: dd97140c-ee5a-4d06-915a-f3895912d7db &bull; Versión: 2.1.2
          </p>
        </div>
      </footer>
    </div>
  );
}
