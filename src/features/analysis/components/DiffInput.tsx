import { useId, useRef, useState, type ChangeEvent, type DragEvent } from 'react'
import { FileText, Upload, X } from 'lucide-react'

export type DiffInputMode = 'paste' | 'upload'

export interface DiffInputProps {
  mode: DiffInputMode
  onModeChange: (mode: DiffInputMode) => void
  diffContent: string
  onDiffContentChange: (content: string) => void
  patchFileName: string | null
  patchFileSize: number | null
  onPatchFileSelect: (fileName: string, fileSize: number, content: string) => void
  onPatchFileRemove: () => void
  error?: string
}

const ACCEPTED_PATCH_EXTENSIONS = ['.patch', '.diff']

function isValidPatchFile(fileName: string): boolean {
  const lower = fileName.toLowerCase()
  return ACCEPTED_PATCH_EXTENSIONS.some((ext) => lower.endsWith(ext))
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  const kb = bytes / 1024
  return kb < 1024 ? `${kb.toFixed(1)} KB` : `${(kb / 1024).toFixed(1)} MB`
}

/**
 * Dual-mode Git diff input supporting direct monospace diff pasting
 * and .patch / .diff file upload via the browser File API.
 */
export function DiffInput({
  mode,
  onModeChange,
  diffContent,
  onDiffContentChange,
  patchFileName,
  patchFileSize,
  onPatchFileSelect,
  onPatchFileRemove,
  error,
}: DiffInputProps) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const textareaId = useId()
  const [isDragging, setIsDragging] = useState(false)
  const [fileError, setFileError] = useState<string | null>(null)

  const readPatchFile = async (file: File) => {
    if (!isValidPatchFile(file.name)) {
      setFileError('Only .patch and .diff files are supported.')
      return
    }

    try {
      const text = await file.text()
      setFileError(null)
      onPatchFileSelect(file.name, file.size, text)
    } catch {
      setFileError('Unable to read the selected patch file.')
    }
  }

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (file) {
      void readPatchFile(file)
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
    const file = event.dataTransfer.files?.[0]
    if (file) {
      void readPatchFile(file)
    }
  }

  const displayedError = fileError ?? error

  return (
    <section className="panel form-section" aria-labelledby="diff-input-heading">
      <div className="form-section-header">
        <div>
          <h2 id="diff-input-heading" className="form-section-title">
            Git Diff
          </h2>
          <p className="form-section-description">
            Provide the diff for the changes you want ChangeLens to evaluate.
          </p>
        </div>

        <div className="tab-group" role="tablist" aria-label="Diff input method">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'paste'}
            className={mode === 'paste' ? 'tab-btn tab-btn--active' : 'tab-btn'}
            onClick={() => {
              setFileError(null)
              onModeChange('paste')
            }}
          >
            Paste Git Diff
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'upload'}
            className={mode === 'upload' ? 'tab-btn tab-btn--active' : 'tab-btn'}
            onClick={() => {
              setFileError(null)
              onModeChange('upload')
            }}
          >
            Upload Patch File
          </button>
        </div>
      </div>

      {mode === 'paste' ? (
        <div className="field-group">
          <label htmlFor={textareaId} className="sr-only">
            Paste Git Diff
          </label>
          <textarea
            id={textareaId}
            className={
              displayedError ? 'diff-textarea input-error' : 'diff-textarea'
            }
            value={diffContent}
            onChange={(event) => onDiffContentChange(event.target.value)}
            placeholder={`diff --git a/src/cart/pricing.ts b/src/cart/pricing.ts\nindex 3a4b912..8f2c110 100644\n--- a/src/cart/pricing.ts\n+++ b/src/cart/pricing.ts`}
            rows={10}
            spellCheck={false}
            aria-invalid={Boolean(displayedError)}
          />
        </div>
      ) : (
        <div className="patch-upload-area">
          <input
            ref={fileInputRef}
            type="file"
            accept=".patch,.diff"
            className="sr-only"
            onChange={handleFileChange}
            aria-label="Upload .patch or .diff file"
          />

          {patchFileName ? (
            <div className="uploaded-file-row">
              <div className="uploaded-file-info">
                <FileText
                  size={16}
                  className="uploaded-file-icon"
                  aria-hidden="true"
                />
                <span className="uploaded-file-name">{patchFileName}</span>
                {patchFileSize !== null && (
                  <span className="uploaded-file-size">
                    {formatBytes(patchFileSize)}
                  </span>
                )}
              </div>

              <button
                type="button"
                className="icon-remove-btn"
                onClick={() => {
                  setFileError(null)
                  onPatchFileRemove()
                }}
                aria-label={`Remove ${patchFileName}`}
              >
                <X size={15} />
              </button>
            </div>
          ) : (
            <div
              className={
                isDragging ? 'dropzone dropzone--active' : 'dropzone'
              }
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  fileInputRef.current?.click()
                }
              }}
              role="button"
              tabIndex={0}
              aria-label="Select or drop a .patch or .diff file"
            >
              <Upload size={18} className="dropzone-icon" aria-hidden="true" />
              <p className="dropzone-title">
                Drop a patch file here, or <span className="dropzone-link">browse</span>
              </p>
              <p className="dropzone-hint">Supports .patch and .diff files</p>
            </div>
          )}
        </div>
      )}

      {displayedError && (
        <p className="field-error" role="alert">
          {displayedError}
        </p>
      )}
    </section>
  )
}
