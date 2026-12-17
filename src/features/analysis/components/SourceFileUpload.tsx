import { useRef, useState, type ChangeEvent, type DragEvent } from 'react'
import { AlertCircle, CheckCircle2, FileCode2, Trash2, Upload } from 'lucide-react'

export type FileUploadStatus = 'reading' | 'ready' | 'error'

export interface UploadedSourceFile {
  name: string
  size: number
  type: string
  content: string
  status: FileUploadStatus
}

export interface SourceFileUploadProps {
  files: readonly UploadedSourceFile[]
  onAddFiles: (newFiles: UploadedSourceFile[]) => void
  onRemoveFile: (fileName: string) => void
}

const ACCEPTED_SOURCE_EXTENSIONS = ['.js', '.jsx', '.ts', '.tsx']

function isValidSourceFile(fileName: string): boolean {
  const lower = fileName.toLowerCase()
  return ACCEPTED_SOURCE_EXTENSIONS.some((ext) => lower.endsWith(ext))
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  const kb = bytes / 1024
  return kb < 1024 ? `${kb.toFixed(1)} KB` : `${(kb / 1024).toFixed(1)} MB`
}

/**
 * Multi-file source uploader supporting drag-and-drop and click selection for
 * .js, .jsx, .ts, and .tsx files, reading contents via the browser File API.
 */
export function SourceFileUpload({
  files,
  onAddFiles,
  onRemoveFile,
}: SourceFileUploadProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [isDragging, setIsDragging] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  const processFiles = async (fileList: FileList) => {
    const existingNames = new Set(files.map((item) => item.name))
    const batchNames = new Set<string>()
    const skippedDuplicates: string[] = []
    const skippedInvalid: string[] = []
    const validFiles: File[] = []

    for (const file of Array.from(fileList)) {
      if (!isValidSourceFile(file.name)) {
        skippedInvalid.push(file.name)
        continue
      }
      if (existingNames.has(file.name) || batchNames.has(file.name)) {
        skippedDuplicates.push(file.name)
        continue
      }
      batchNames.add(file.name)
      validFiles.push(file)
    }

    if (validFiles.length > 0) {
      const readResults = await Promise.all(
        validFiles.map(async (file): Promise<UploadedSourceFile> => {
          try {
            const content = await file.text()
            return {
              name: file.name,
              size: file.size,
              type: file.type || 'text/plain',
              content,
              status: 'ready',
            }
          } catch {
            return {
              name: file.name,
              size: file.size,
              type: file.type || 'text/plain',
              content: '',
              status: 'error',
            }
          }
        }),
      )

      onAddFiles(readResults)
    }

    const messages: string[] = []
    if (skippedDuplicates.length > 0) {
      messages.push(
        `Skipped duplicate file(s): ${skippedDuplicates.join(', ')}.`,
      )
    }
    if (skippedInvalid.length > 0) {
      messages.push(
        `Unsupported file type skipped (allowed: .js, .jsx, .ts, .tsx): ${skippedInvalid.join(', ')}.`,
      )
    }
    setNotice(messages.length > 0 ? messages.join(' ') : null)
  }

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    if (event.target.files && event.target.files.length > 0) {
      void processFiles(event.target.files)
    }
    event.target.value = ''
  }

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setIsDragging(true)
  }

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setIsDragging(false)
  }

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setIsDragging(false)
    if (event.dataTransfer.files && event.dataTransfer.files.length > 0) {
      void processFiles(event.dataTransfer.files)
    }
  }

  return (
    <section
      className="panel form-section"
      aria-labelledby="source-files-heading"
    >
      <div className="form-section-header">
        <div>
          <h2 id="source-files-heading" className="form-section-title">
            Relevant Source Files
          </h2>
          <p className="form-section-description">
            Relevant source files provide context for identifying affected
            components and dependencies.
          </p>
        </div>
      </div>

      <input
        ref={inputRef}
        type="file"
        multiple
        accept=".js,.jsx,.ts,.tsx"
        className="sr-only"
        onChange={handleFileChange}
        aria-label="Upload source files (.js, .jsx, .ts, .tsx)"
      />

      <div
        className={isDragging ? 'dropzone dropzone--active' : 'dropzone'}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onClick={() => inputRef.current?.click()}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            inputRef.current?.click()
          }
        }}
        role="button"
        tabIndex={0}
        aria-label="Select or drop source files"
      >
        <Upload size={18} className="dropzone-icon" aria-hidden="true" />
        <p className="dropzone-title">
          Drag and drop source files here, or{' '}
          <span className="dropzone-link">select files</span>
        </p>
        <p className="dropzone-hint">
          Supports multiple .js, .jsx, .ts, and .tsx files
        </p>
      </div>

      {notice && (
        <p className="field-notice" role="status">
          {notice}
        </p>
      )}

      {files.length === 0 ? (
        <p className="empty-files-message">
          No source files uploaded yet. Add modified or dependent files to
          improve component impact detection.
        </p>
      ) : (
        <ul className="source-file-list" aria-label="Uploaded source files">
          {files.map((file) => (
            <li key={file.name} className="uploaded-file-row">
              <div className="uploaded-file-info">
                <FileCode2
                  size={16}
                  className="uploaded-file-icon"
                  aria-hidden="true"
                />
                <span className="uploaded-file-name">{file.name}</span>
                <span className="uploaded-file-size">
                  {formatFileSize(file.size)}
                </span>
              </div>

              <div className="uploaded-file-actions">
                <span
                  className={
                    file.status === 'error'
                      ? 'file-status file-status--error'
                      : 'file-status file-status--ready'
                  }
                >
                  {file.status === 'error' ? (
                    <AlertCircle size={13} aria-hidden="true" />
                  ) : (
                    <CheckCircle2 size={13} aria-hidden="true" />
                  )}
                  <span>{file.status === 'error' ? 'Failed' : 'Ready'}</span>
                </span>

                <button
                  type="button"
                  className="icon-remove-btn"
                  onClick={() => {
                    setNotice(null)
                    onRemoveFile(file.name)
                  }}
                  aria-label={`Remove ${file.name}`}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
