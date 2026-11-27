import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { db } from '../../lib/db'

function Qr({ text, label }) {
  const [src, setSrc] = useState(null)
  useEffect(() => {
    QRCode.toDataURL(text, { margin: 1, width: 360, color: { dark: '#08301f', light: '#ffffff' } }).then(setSrc).catch(() => setSrc(null))
  }, [text])
  return (
    <figure className="qr">
      {src && <img src={src} alt={`Código QR para ${text}`} />}
      <figcaption>
        <strong>{label}</strong>
        <span className="mono">{text}</span>
      </figcaption>
    </figure>
  )
}

/** Painel do modo portátil: endereços para os telemóveis, QR codes e palavra-passe. */
export default function ServerPanel({ user }) {
  const [info, setInfo] = useState(null)
  const [pw, setPw] = useState('')
  const [msg, setMsg] = useState(null)
  const [open, setOpen] = useState(false)

  const load = () => db.info().then(setInfo).catch(() => {})
  useEffect(() => {
    load()
  }, [])
  if (!info) return null

  const base = info.addresses[0] ? `http://${info.addresses[0]}:${info.port}` : null

  async function savePw(e) {
    e.preventDefault()
    setMsg(null)
    try {
      await db.setPassword(pw)
      setPw('')
      setMsg({ ok: true, text: 'Palavra-passe guardada. Quem estava ligado nos telemóveis tem de voltar a entrar.' })
      load()
    } catch (err) {
      setMsg({ ok: false, text: err.message })
    }
  }

  return (
    <div className="panel server-panel">
      <div className="server-head">
        <div>
          <h3>Ligar telemóveis</h3>
          <p className="small muted">
            {base
              ? 'Os telemóveis têm de estar ligados à mesma rede Wi-Fi que este portátil.'
              : 'O portátil não está ligado a nenhuma rede. Só funciona neste portátil.'}
          </p>
        </div>
        {base && (
          <button type="button" className="btn small" onClick={() => setOpen(!open)} aria-expanded={open}>
            {open ? 'Esconder códigos' : 'Mostrar códigos QR'}
          </button>
        )}
      </div>

      {base && open && (
        <div className="qr-row">
          <Qr text={`${base}/`} label="Classificação (público)" />
          <Qr text={`${base}/admin`} label="Gestão (organização)" />
        </div>
      )}
      {base && info.addresses.length > 1 && open && (
        <p className="small muted">Outros endereços deste portátil: {info.addresses.slice(1).map((a) => `http://${a}:${info.port}`).join(', ')}</p>
      )}

      {user?.local && (
        <form className="inline-form" onSubmit={savePw}>
          <label className="field grow">
            <span>{info.hasPassword ? 'Mudar a palavra-passe dos telemóveis' : 'Palavra-passe para os telemóveis da organização'}</span>
            <input type="text" autoComplete="off" value={pw} minLength={4} onChange={(e) => setPw(e.target.value)} placeholder="Pelo menos 4 caracteres" />
          </label>
          <button className="btn primary" disabled={pw.length < 4}>Guardar palavra-passe</button>
        </form>
      )}
      {!info.hasPassword && <p className="small">Sem palavra-passe, só este portátil pode lançar resultados. Os telemóveis podem ver a classificação.</p>}
      {msg && <p className={msg.ok ? 'rr-msg ok' : 'form-error'} role="status">{msg.text}</p>}
      {info.dataDir && (
        <p className="small muted data-dir">
          Dados e cópias de segurança: <span className="mono">{info.dataDir}</span>{' '}
          <button type="button" className="btn ghost small" onClick={() => db.openDataDir()}>Abrir pasta</button>
        </p>
      )}
    </div>
  )
}
