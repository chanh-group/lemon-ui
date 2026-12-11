import React, { useEffect, useRef, useState } from 'react'
import { Dialog, DialogOverlay, DialogPortal, DialogTitle } from '@/components/ui/dialog'
import { Dialog as DialogPrimitive } from 'radix-ui'
import {
  Cancel01Icon as CloseData,
  Download01Icon as DownloadData,
  File01Icon as FileData,
} from '@hugeicons/core-free-icons'
import { createIcon } from '@/components/icons/hugeIcon'
import type { MessageAttachmentItem } from '@/features/messaging/types/message.types'
import { formatBytes, isHtml, isPdf, isText } from '@/features/file/utils/fileTypes'

const CloseIcon = createIcon(CloseData)
const DownloadIcon = createIcon(DownloadData)
const FileIcon = createIcon(FileData)

interface DocumentPreviewModalProps {
  attachment: MessageAttachmentItem | null
  onClose: () => void
}

export function DocumentPreviewModal(props: DocumentPreviewModalProps) {
  const { attachment, onClose } = props
  const previousFocus = useRef<HTMLElement | null>(null)
  const textUrl =
    attachment && isText(attachment.mimeType, attachment.fileName)
      ? attachment.previewUrl || attachment.downloadUrl
      : undefined
  return (
    <Dialog
      open={Boolean(attachment)}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DialogPortal>
        <DialogOverlay className="z-100 bg-black/75 backdrop-blur-xs" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          onOpenAutoFocus={() => {
            previousFocus.current = document.activeElement as HTMLElement | null
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            previousFocus.current?.focus()
          }}
          className="fixed top-1/2 left-1/2 z-100 flex flex-col w-[calc(100%-2rem)] sm:w-[calc(100%-3rem)] max-w-4xl sm:max-w-4xl h-[85vh] -translate-x-1/2 -translate-y-1/2 gap-0 p-0 rounded-2xl border bg-card border-border shadow-2xl overflow-hidden outline-none duration-200 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95"
        >
          {attachment && <DocumentPreviewContent key={textUrl ?? ''} {...props} />}
        </DialogPrimitive.Content>
      </DialogPortal>
    </Dialog>
  )
}

function DocumentPreviewContent({ attachment, onClose }: DocumentPreviewModalProps) {
  const isPdfDoc = Boolean(attachment && isPdf(attachment.mimeType, attachment.fileName))
  const isHtmlDoc = Boolean(attachment && isHtml(attachment.mimeType, attachment.fileName))
  const isTextDoc = Boolean(attachment && isText(attachment.mimeType, attachment.fileName))
  const [textContent, setTextContent] = useState<string | null>(null)
  const [loading, setLoading] = useState(isTextDoc)
  const [error, setError] = useState<string | null>(null)

  const textUrl = isTextDoc ? attachment?.previewUrl || attachment?.downloadUrl : undefined
  useEffect(() => {
    if (textUrl) {
      let isMounted = true
      const controller = new AbortController()
      fetch(textUrl, { signal: controller.signal })
        .then(async (res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`)
          return res.text()
        })
        .then((text) => {
          if (isMounted) {
            setTextContent(text)
            setLoading(false)
          }
        })
        .catch((err) => {
          if (isMounted) {
            setError(err instanceof Error ? err.message : 'Không thể tải nội dung văn bản')
            setLoading(false)
          }
        })

      return () => {
        isMounted = false
        controller.abort()
      }
    }
  }, [textUrl])

  if (!attachment) return null

  const handleDownload = (e: React.MouseEvent) => {
    e.stopPropagation()
    const url = attachment.downloadUrl || attachment.previewUrl
    const a = document.createElement('a')
    a.href = url
    a.download = attachment.fileName || 'document'
    a.target = '_blank'
    a.rel = 'noopener noreferrer'
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
  }

  return (
    <>
      {/* Modal Header */}
      <div className="flex items-center justify-between px-5 py-3.5 border-b border-border bg-muted/50">
        <div className="flex items-center gap-3 min-w-0">
          <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
            <FileIcon className="size-5" />
          </div>
          <div className="min-w-0">
            <DialogTitle className="text-sm font-semibold text-foreground truncate">
              {attachment.fileName || 'Document preview'}
            </DialogTitle>
            <p className="text-xs text-muted-foreground">
              {formatBytes(attachment.sizeBytes)} • {attachment.mimeType}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleDownload}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-medium hover:bg-primary/90 transition-colors shadow-xs"
          >
            <DownloadIcon className="size-4" />
            <span>Tải xuống</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="grid size-8 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
            title="Đóng (Esc)"
          >
            <CloseIcon className="size-5" />
          </button>
        </div>
      </div>

      {/* Modal Body */}
      <div className="flex-1 overflow-hidden bg-background relative flex flex-col">
        {isPdfDoc ? (
          <iframe
            src={attachment.previewUrl || attachment.downloadUrl}
            title={attachment.fileName}
            className="w-full h-full border-0"
          />
        ) : isHtmlDoc ? (
          // sandbox without allow-same-origin: page chạy ở origin rỗng, không đọc được app origin
          <iframe
            src={attachment.previewUrl || attachment.downloadUrl}
            sandbox="allow-scripts"
            title={attachment.fileName}
            className="w-full h-full border-0"
          />
        ) : isTextDoc ? (
          <div className="flex-1 overflow-auto p-4 sm:p-6 font-mono text-xs leading-relaxed text-foreground select-text">
            {loading ? (
              <div className="flex items-center justify-center h-full text-muted-foreground">
                Đang tải nội dung văn bản...
              </div>
            ) : error ? (
              <div className="flex flex-col items-center justify-center h-full text-destructive gap-2">
                <p>{error}</p>
                <button
                  onClick={handleDownload}
                  className="underline text-xs text-foreground cursor-pointer"
                >
                  Bấm vào đây để tải về xem trực tiếp
                </button>
              </div>
            ) : (
              <pre className="whitespace-pre-wrap wrap-break-word">{textContent}</pre>
            )}
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center h-full text-center p-6 gap-3">
            <FileIcon className="size-16 text-muted-foreground" />
            <p className="text-sm font-medium text-foreground">
              Định dạng tệp này không hỗ trợ xem trước trực tiếp.
            </p>
            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition-colors shadow-sm"
            >
              <DownloadIcon className="size-4" />
              <span>Tải tệp về máy ({formatBytes(attachment.sizeBytes)})</span>
            </button>
          </div>
        )}
      </div>
    </>
  )
}
