import { useCallback, useState } from 'react'
import { useDropzone, type FileRejection } from 'react-dropzone'
import { Upload, FileText, AlertCircle, CheckCircle, Loader2 } from 'lucide-react'
import { analyzeModelFile, isValidFileType } from '../utils/modelParser'
import { FileAnalysis } from '../types'

const MAX_FILES = 10
const MAX_FILE_MB = 100
const LARGE_FILE_BYTES = 25 * 1024 * 1024

export interface AnalyzedFile {
  file: File
  analysis: FileAnalysis
}

const formatBytes = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

const describeUnsupported = (name: string): string => {
  if (/\.(step|stp|iges|igs|sldprt|sldasm|x_t|f3d|ipt|dwg|dxf|scad|blend|fbx|ply|amf)$/i.test(name)) {
    return 'Please export it from your design program as STL, OBJ or 3MF.'
  }
  if (/\.(zip|rar|7z)$/i.test(name)) return 'Please unzip it and upload the models inside.'
  if (/\.(gcode|bgcode)$/i.test(name)) return 'Please upload the 3D model, not the sliced file.'
  return 'We accept STL, OBJ and 3MF.'
}

// Reasons a file is turned away before we even open it.
const findProblem = (file: File): string | null => {
  if (!isValidFileType(file)) return describeUnsupported(file.name)
  if (file.size > MAX_FILE_MB * 1024 * 1024) {
    return `It is ${formatBytes(file.size)}; the limit is ${MAX_FILE_MB} MB per file.`
  }
  return null
}

interface FileUploadProps {
  files: File[]
  onFilesAnalyzed: (entries: AnalyzedFile[]) => void
  onClear: () => void
  isAnalyzing: boolean
  setIsAnalyzing: (value: boolean) => void
}

interface Problem {
  name: string
  reason: string
}

const FileUpload = ({ files, onFilesAnalyzed, onClear, isAnalyzing, setIsAnalyzing }: FileUploadProps) => {
  const [problems, setProblems] = useState<Problem[]>([])
  const [tooMany, setTooMany] = useState<number | null>(null)
  const [progress, setProgress] = useState<{ index: number; total: number; file: File } | null>(null)

  const onDrop = useCallback(async (accepted: File[], rejections: FileRejection[]) => {
    const dropped = [...accepted, ...rejections.map((rejection) => rejection.file)]
    if (dropped.length === 0) return

    setProblems([])
    setTooMany(null)
    if (dropped.length > MAX_FILES) {
      setTooMany(dropped.length)
      return
    }

    const found: Problem[] = []
    const candidates = dropped.filter((file) => {
      const reason = findProblem(file)
      if (reason) found.push({ name: file.name, reason })
      return !reason
    })

    setIsAnalyzing(true)
    const analyzed: AnalyzedFile[] = []
    try {
      // One at a time: opening ten large models at once can exhaust a phone.
      for (const [index, file] of candidates.entries()) {
        setProgress({ index, total: candidates.length, file })
        try {
          analyzed.push({ file, analysis: await analyzeModelFile(file) })
        } catch (error) {
          found.push({ name: file.name, reason: error instanceof Error ? error.message : 'It could not be read.' })
        }
      }
    } finally {
      setProgress(null)
      setIsAnalyzing(false)
    }

    setProblems(found)
    if (analyzed.length > 0) onFilesAnalyzed(analyzed)
  }, [onFilesAnalyzed, setIsAnalyzing])

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    // Limits are checked in onDrop so that every rejected file gets a reason.
    accept: {
      'model/stl': ['.stl'],
      'model/obj': ['.obj'],
      'model/3mf': ['.3mf'],
      'application/octet-stream': ['.stl', '.obj', '.3mf']
    },
    disabled: isAnalyzing
  })

  return (
    <div className="w-full">
      <div
        {...getRootProps()}
        className={`relative p-6 py-12 md:p-12 min-h-[340px] lg:min-h-[clamp(380px,calc(100svh-430px),600px)] flex flex-col justify-center text-center cursor-pointer transition-colors ${
          isDragActive ? 'golden' : 'bg-sheet hover:bg-raised'
        } ${isAnalyzing ? 'pointer-events-none' : ''}`}
      >
        <input {...getInputProps()} />

        {isAnalyzing ? (
          <div className="flex flex-col items-center gap-4" role="status">
            <Loader2 className="w-12 h-12 text-live animate-spin" />
            <div className="max-w-full">
              <p className="font-display text-4xl leading-none font-extrabold">
                {progress && progress.total > 1
                  ? `Analyzing model ${progress.index + 1} of ${progress.total}...`
                  : 'Analyzing your model...'}
              </p>
              {progress && <p className="text-muted text-sm mt-1 truncate">{progress.file.name}</p>}
              {progress && progress.file.size > LARGE_FILE_BYTES && (
                <p className="text-faint text-sm mt-1">
                  This is a large file ({formatBytes(progress.file.size)}), so it can take up to a minute.
                </p>
              )}
            </div>
          </div>
        ) : files.length > 0 ? (
          <div className="flex flex-col items-center gap-4">
            <div className="w-16 h-16 rounded-full bg-earth/15 flex items-center justify-center">
              <CheckCircle className="w-9 h-9 text-earth" />
            </div>
            <div className="max-w-full">
              <p className="font-display text-4xl leading-none font-extrabold break-words">
                {files.length === 1 ? files[0].name : `${files.length} models ready`}
              </p>
              <p className="text-muted text-sm mt-1">
                {formatBytes(files.reduce((total, file) => total + file.size, 0))}
              </p>
            </div>
            {files.length > 1 && (
              <ul className="w-full max-w-md bg-ground rounded-lg p-4 text-left space-y-1 text-ink">
                {files.map((file, index) => (
                  <li key={index} className="truncate">{index + 1}. {file.name}</li>
                ))}
              </ul>
            )}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                setProblems([])
                onClear()
              }}
              className="link"
            >
              Upload different files
            </button>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-4">
            <div className="w-20 h-20 rounded-full flex items-center justify-center bg-gold">
              <Upload className="w-7 h-7 md:w-8 md:h-8 text-live-ink" />
            </div>
            <div>
              <p className="display-2 !text-[clamp(2.5rem,4.4vw,4.5rem)]">
                {isDragActive ? (
                  'Drop your files here'
                ) : (
                  <>
                    <span className="lg:hidden">Tap to choose your 3D model</span>
                    <span className="hidden lg:inline">Drag &amp; drop your 3D model</span>
                  </>
                )}
              </p>
              <p className="hidden lg:block text-muted text-lg mt-2">or click to browse files</p>
            </div>
            <div className="flex items-center gap-2 text-muted max-w-[46ch]">
              <FileText className="hidden sm:block w-5 h-5 shrink-0" />
              <span>STL, OBJ or 3MF, including multi-plate projects. Up to {MAX_FILES} files, {MAX_FILE_MB} MB each.</span>
            </div>
          </div>
        )}
      </div>

      {(tooMany !== null || problems.length > 0) && (
        <div className="mt-4 p-4 bg-warn/10 rounded-lg flex items-start gap-3" role="alert">
          <AlertCircle className="w-5 h-5 text-warn shrink-0 mt-0.5" />
          <div className="min-w-0 text-sm text-ink">
            {tooMany !== null ? (
              <p className="font-medium">
                You chose {tooMany} files. Please upload up to {MAX_FILES} at a time.
              </p>
            ) : (
              <>
                <p className="font-medium">
                  {files.length > 0
                    ? `${problems.length === 1 ? 'One file was' : `${problems.length} files were`} skipped and not included in your quote:`
                    : `We couldn't use ${problems.length === 1 ? 'this file' : 'these files'}:`}
                </p>
                <ul className="mt-1 space-y-1">
                  {problems.map((problem, index) => (
                    <li key={index} className="break-words">
                      <span className="font-medium">{problem.name}</span>: {problem.reason}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

export default FileUpload
