import { MaximizeIcon, MinimizeIcon, RestoreIcon, WindowCloseIcon } from './Icons'

interface Props {
  maximized: boolean
  labels: { minimize: string; maximize: string; restore: string; close: string }
  onCommand: (command: 'minimize' | 'maximize' | 'close') => void
}

/** Minimize, maximize/restore and close for a window drawn without a system title bar. */
export default function WindowControls({ maximized, labels, onCommand }: Props): JSX.Element {
  return (
    <div className="window-controls">
      <button
        type="button"
        aria-label={labels.minimize}
        title={labels.minimize}
        onClick={() => onCommand('minimize')}
      >
        <MinimizeIcon />
      </button>
      <button
        type="button"
        aria-label={maximized ? labels.restore : labels.maximize}
        title={maximized ? labels.restore : labels.maximize}
        onClick={() => onCommand('maximize')}
      >
        {maximized ? <RestoreIcon /> : <MaximizeIcon />}
      </button>
      <button
        type="button"
        className="window-controls__close"
        aria-label={labels.close}
        title={labels.close}
        onClick={() => onCommand('close')}
      >
        <WindowCloseIcon />
      </button>
    </div>
  )
}
