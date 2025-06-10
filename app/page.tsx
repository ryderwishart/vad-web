"use client"

import { useState, useRef, useEffect, useCallback } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Mic, MicOff, AlertCircle, Loader2 } from "lucide-react"

// Polyfills for onnxruntime-web dependencies
import { Buffer } from "buffer"
import Long from "long"

if (typeof window !== "undefined") {
  if (typeof window.Buffer === "undefined") {
    window.Buffer = Buffer
  }
  if (typeof (window as any).Long === "undefined") {
    ;(window as any).Long = Long
  }
}

// Define the type for the VAD module
type MicVADModuleType = typeof import("@ricky0123/vad-web")

interface Recording {
  id: string
  audioUrl: string
  timestamp: string
}

// CDN URLs for VAD assets
const SILERO_VAD_MODEL_URL = "https://cdn.jsdelivr.net/gh/ricky0123/vad-web@0.0.12/models/silero_vad.onnx"
const ONNX_RUNTIME_WASM_URL = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.18.0/dist/ort-wasm-simd.wasm"
// If SIMD is not supported or causes issues, try the non-SIMD version:
// const ONNX_RUNTIME_WASM_URL = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.18.0/dist/ort-wasm.wasm";

export default function VoiceRecorderPage() {
  const [vadModule, setVadModule] = useState<MicVADModuleType | null>(null)
  const [isLoadingModule, setIsLoadingModule] = useState(true)
  const [moduleLoadError, setModuleLoadError] = useState<string | null>(null)

  const [isListening, setIsListening] = useState(false)
  const [vadStatus, setVadStatus] = useState<string>("Idle")
  const [recordings, setRecordings] = useState<Recording[]>([])
  const [error, setError] = useState<string | null>(null)

  const vadRef = useRef<any>(null) // Using 'any' for MicVAD instance type
  const recordingsListRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    import("@ricky0123/vad-web")
      .then((module) => {
        // You could also try setting ort.env.wasm.wasmPaths here if needed,
        // but MicVAD should handle it with frameworkURL.
        // Example: module.ort.env.wasm.wasmPaths = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.18.0/dist/";
        setVadModule(module)
        setIsLoadingModule(false)
      })
      .catch((err) => {
        console.error("Failed to load MicVAD module:", err)
        setModuleLoadError(
          `Failed to load audio processing module. This can happen on some browsers or networks. Please try refreshing. Error: ${err.message}`,
        )
        setIsLoadingModule(false)
      })
  }, [])

  useEffect(() => {
    if (recordingsListRef.current) {
      recordingsListRef.current.scrollTop = recordingsListRef.current.scrollHeight
    }
  }, [recordings])

  const handleToggleListening = useCallback(async () => {
    if (!vadModule) {
      setError(moduleLoadError || "VAD module is not loaded yet. Please wait or refresh.")
      console.error("vadModule not loaded")
      return
    }
    const { MicVAD, utils } = vadModule

    if (isListening) {
      if (vadRef.current) {
        vadRef.current.destroy()
        vadRef.current = null
      }
      setIsListening(false)
      setVadStatus("Idle")
      setError(null)
    } else {
      setVadStatus("Initializing...")
      setError(null)
      try {
        const vad = await MicVAD.new({
          modelURL: SILERO_VAD_MODEL_URL,
          frameworkURL: ONNX_RUNTIME_WASM_URL,
          onSpeechStart: () => {
            setVadStatus("Speech detected...")
          },
          onSpeechEnd: (audio: Float32Array) => {
            setVadStatus("Processing audio...")
            if (audio.length > 0) {
              const wavBuffer = utils.encodeWAV(audio)
              const blob = new Blob([wavBuffer], { type: "audio/wav" })
              const audioUrl = URL.createObjectURL(blob)
              const newRecording: Recording = {
                id: Date.now().toString() + Math.random().toString(36).substring(7),
                audioUrl,
                timestamp: new Date().toLocaleTimeString(),
              }
              setRecordings((prev) => [...prev, newRecording])
            }
            setVadStatus("Listening...")
          },
          onVADMisfire: () => {
            setVadStatus("VAD misfire, still listening...")
          },
        })
        vadRef.current = vad
        vad.start()
        setIsListening(true)
        setVadStatus("Listening...")
      } catch (e) {
        console.error("Failed to start VAD:", e)
        let errorMessage = "Failed to start microphone. "
        if (e instanceof Error) {
          if (e.name === "NotAllowedError" || e.message.includes("Permission denied")) {
            errorMessage += "Microphone permission denied."
          } else if (e.message.includes("Requested device not found")) {
            errorMessage += "No microphone found."
          } else {
            errorMessage += e.message
          }
        } else {
          errorMessage += "An unknown error occurred."
        }
        setError(errorMessage)
        setVadStatus("Error")
        setIsListening(false)
      }
    }
  }, [isListening, vadModule, moduleLoadError])

  useEffect(() => {
    return () => {
      if (vadRef.current) {
        vadRef.current.destroy()
      }
    }
  }, [])

  if (isLoadingModule) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen p-4 bg-background text-foreground">
        <Loader2 className="w-12 h-12 animate-spin text-primary mb-4" />
        <p>Loading audio processing module...</p>
      </div>
    )
  }

  if (moduleLoadError) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen p-4 bg-background text-foreground">
        <AlertCircle className="w-12 h-12 text-red-500 mb-4" />
        <p className="text-red-500 text-center max-w-md">{moduleLoadError}</p>
        <Button onClick={() => window.location.reload()} className="mt-4">
          Refresh Page
        </Button>
      </div>
    )
  }

  return (
    <div className="flex flex-col items-center justify-center min-h-screen p-2 sm:p-4 bg-muted/40">
      <Card className="w-full max-w-lg shadow-xl">
        <CardHeader>
          <CardTitle className="text-2xl flex items-center">
            <Mic className="mr-2 h-6 w-6 text-primary" /> Voice Activity Recorder
          </CardTitle>
          <CardDescription>Records audio in chunks when voice is detected. Uses in-browser VAD.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="flex flex-col items-center space-y-3">
            <Button onClick={handleToggleListening} disabled={!vadModule} size="lg" className="w-full sm:w-auto">
              {isListening ? (
                <>
                  <MicOff className="mr-2 h-5 w-5" /> Stop Listening
                </>
              ) : (
                <>
                  <Mic className="mr-2 h-5 w-5" /> Start Listening
                </>
              )}
            </Button>
            <p className="text-sm text-muted-foreground h-5">
              Status: <span className="font-semibold text-foreground">{vadStatus}</span>
            </p>
            {error && (
              <div className="text-sm text-red-500 bg-red-100 p-3 rounded-md flex items-center">
                <AlertCircle className="h-4 w-4 mr-2" /> {error}
              </div>
            )}
          </div>

          <div className="space-y-2">
            <h3 className="text-lg font-semibold">Recordings:</h3>
            {recordings.length === 0 && !isListening && (
              <p className="text-sm text-muted-foreground">No recordings yet. Click "Start Listening" to begin.</p>
            )}
            {recordings.length === 0 && isListening && vadStatus === "Listening..." && (
              <p className="text-sm text-muted-foreground">Listening for voice...</p>
            )}
            <ScrollArea className="h-[250px] sm:h-[300px] w-full rounded-md border p-3 bg-background">
              <div ref={recordingsListRef} className="space-y-3">
                {recordings.map((rec) => (
                  <div key={rec.id} className="p-3 rounded-lg border bg-card shadow-sm">
                    <p className="text-xs text-muted-foreground mb-1">Recorded at: {rec.timestamp}</p>
                    <audio controls src={rec.audioUrl} className="w-full h-10" />
                  </div>
                ))}
              </div>
            </ScrollArea>
          </div>
        </CardContent>
        <CardFooter>
          <p className="text-xs text-muted-foreground text-center w-full">
            Powered by @ricky0123/vad-web. Audio is processed locally in your browser.
          </p>
        </CardFooter>
      </Card>
    </div>
  )
}
