import { useEffect, useState } from 'react'
import { describeUploadSteps, uploadOverallPercent, type MultitrackUploadState } from '../utils/multitracks'

type Props = {
  upload: MultitrackUploadState
  onCancel?: () => void
}

const STEP_ICON = { pending: '○', active: '●', done: '✓', error: '!' } as const

/** Avance de la subida de un ZIP: barra general y los dos pasos (subir y preparar). */
const MultitrackUploadProgress = ({ upload, onCancel }: Props) => {
  // Reloj para que "quedan ~X" se actualice aunque el navegador no informe avance por un momento.
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (upload.phase !== 'uploading') return
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [upload.phase])

  const percent = Math.round(uploadOverallPercent(upload))
  const steps = describeUploadSteps(upload, now)
  const failed = upload.phase === 'failed'

  return (
    <div className="upload-progress" role="status" aria-live="polite">
      <div className="upload-progress__head">
        <strong className="upload-progress__file">{upload.fileName}</strong>
        <span className={`upload-progress__percent${failed ? ' is-error' : ''}`}>
          {failed ? 'Error' : `${percent} %`}
        </span>
      </div>
      <div
        className="upload-progress__track"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-label="Avance de la carga del ZIP"
      >
        <span className={`upload-progress__fill${failed ? ' is-error' : ''}`} style={{ width: `${failed ? 100 : percent}%` }} />
      </div>
      <ol className="upload-steps">
        {steps.map((step, index) => (
          <li key={step.label} className={`upload-steps__item is-${step.state}`}>
            <span className="upload-steps__icon" aria-hidden="true">{STEP_ICON[step.state]}</span>
            <span className="upload-steps__label">
              {index + 1}. {step.label}
            </span>
            {step.detail ? <span className="upload-steps__detail">{step.detail}</span> : null}
          </li>
        ))}
      </ol>
      {upload.phase === 'uploading' && onCancel ? (
        <button type="button" className="ghost upload-progress__cancel" onClick={onCancel}>
          Cancelar subida
        </button>
      ) : null}
      {upload.phase === 'processing' ? (
        <small className="muted">Ya puedes cerrar esta ventana: el servidor termina de preparar las pistas.</small>
      ) : null}
    </div>
  )
}

export default MultitrackUploadProgress
