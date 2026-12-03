import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'

/* ──────────────────────────────────────────────────────────────────────────
 * Elementy interfejsu Windows 95 (klasy z public/win95.css – classic-stylesheets).
 * ────────────────────────────────────────────────────────────────────────── */

/** Ikony pixel-art 16×16; używane przez <Icon name="…" />. Sprite jest renderowany raz w <App />. */
export function IconSprite() {
  return (
    <svg className="sprite" width="0" height="0" aria-hidden="true" focusable="false">
      <symbol id="ico-chart" viewBox="0 0 16 16" shapeRendering="crispEdges">
        <path fill="#fff" d="M1 1h14v14H1z" />
        <path fill="#000" d="M1 1h1v13h13v1H1z" />
        <path fill="#000080" d="M3 11h1v-2h2v-3h2v2h2V4h2V2h2v1h-1v2h-2v4H7V7H6v3H4v2H3z" />
      </symbol>
      <symbol id="ico-lock" viewBox="0 0 16 16" shapeRendering="crispEdges">
        <path fill="#000" d="M5 1h6v1h1v5h2v9H2V7h2V2h1zM6 3v4h4V3z" />
        <path fill="#808080" d="M5 2h6v1H5zM5 3h1v4H5zM10 3h1v4h-1z" />
        <path fill="#ffd700" d="M3 8h10v7H3z" />
        <path fill="#ffffa0" d="M3 8h10v1H3z" />
        <path fill="#806000" d="M3 14h10v1H3zM7 10h2v3H7z" />
      </symbol>
      <symbol id="ico-warning" viewBox="0 0 16 16" shapeRendering="crispEdges">
        <path fill="#000" d="M7 0h2v2h1v3h1v3h1v3h1v3h1v2H1v-2h1v-3h1V8h1V5h1V2h1V0z" />
        <path fill="#ffff00" d="M7 2h2v3h1v3h1v3h1v3H3v-3h1V8h1V5h1V2z" />
        <path fill="#000" d="M7 5h2v5H7zM7 11h2v2H7z" />
      </symbol>
      <symbol id="ico-info" viewBox="0 0 16 16" shapeRendering="crispEdges">
        <path fill="#000" d="M5 0h6v1h2v1h1v2h1v2h1v4h-1v2h-1v2h-1v1h-2v1H5v-1H3v-1H2v-2H1v-2H0V6h1V4h1V2h1V1h2z" />
        <path fill="#0000ff" d="M5 1h6v1h2v2h1v2h1v4h-1v2h-1v2h-2v1H5v-1H3v-2H2v-2H1V6h1V4h1V2h2z" />
        <path fill="#fff" d="M7 3h2v2H7zM6 6h3v6h1v1H6v-1h1V7H6z" />
      </symbol>
    </svg>
  )
}

export type IconName = 'chart' | 'lock' | 'warning' | 'info'

export function Icon({ name, className }: { name: IconName; className?: string }) {
  return (
    <svg className={className} aria-hidden="true" focusable="false">
      <use href={`#ico-${name}`} />
    </svg>
  )
}

/** Okno aplikacji na pulpicie. W ramce agregatora (html.in-frame) pasek tytułu jest ukryty. */
export function AppWindow({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="desktop" id="desktop">
      <main className="window active" id="app-window" aria-labelledby="app-title">
        <div className="title-bar">
          <Icon name="chart" className="title-bar-icon" />
          <div className="title-bar-text" id="app-title">
            {title}
          </div>
        </div>
        <div className="window-body app-body">{children}</div>
      </main>
    </div>
  )
}

/** Okno dialogowe (modalne) na środku pulpitu. */
export function Dialog95({
  title,
  icon,
  children,
  actions,
  onSubmit,
  onClose,
  busy,
}: {
  title: string
  icon: IconName
  children: ReactNode
  actions: ReactNode
  onSubmit?: () => void
  onClose?: () => void
  busy?: boolean
}) {
  useEffect(() => {
    if (!onClose) return
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="modal-backdrop">
      <section
        className={`window dialog active${busy ? ' busy' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="dialog-title"
      >
        <div className="title-bar">
          <div className="title-bar-text" id="dialog-title">
            {title}
          </div>
          {onClose && (
            <div className="title-bar-buttons">
              <button type="button" data-close aria-label="Zamknij" onClick={onClose} />
            </div>
          )}
        </div>
        <form
          className="window-body"
          noValidate
          autoComplete="on"
          onSubmit={(e) => {
            e.preventDefault()
            onSubmit?.()
          }}
        >
          <div className="dialog-content">
            <Icon name={icon} />
            <div className="dialog-text">{children}</div>
          </div>
          <div className="dialog-actions">{actions}</div>
        </form>
      </section>
    </div>
  )
}

/* ──────────────────────────────────────────────────────────────────────────
 * Pasek menu z obsługą myszy i klawiatury (strzałki, Enter, Esc).
 * ────────────────────────────────────────────────────────────────────────── */

export type MenuEntry =
  | { type: 'separator'; id: string }
  | {
      type: 'item'
      id: string
      label: ReactNode
      onSelect: () => void
      shortcut?: string
      /** 'radio' / 'check' dodają znacznik zaznaczenia zgodnie z `checked`. */
      kind?: 'radio' | 'check'
      checked?: boolean
      disabled?: boolean
    }

export interface MenuDef {
  id: string
  label: ReactNode
  items: MenuEntry[]
}

const entriesOf = (li: HTMLElement | undefined): HTMLElement[] =>
  li ? Array.from(li.querySelectorAll<HTMLElement>(':scope > [role=menu] > li:not([role=separator])')) : []

export function MenuBar({ menus, ariaLabel }: { menus: MenuDef[]; ariaLabel: string }) {
  const [open, setOpen] = useState<number | null>(null)
  const [focusReq, setFocusReq] = useState<{ menu: number; entry: 'first' | 'last' } | null>(null)
  const barRef = useRef<HTMLUListElement>(null)

  useEffect(() => {
    if (open === null) return
    const onDown = (e: MouseEvent) => {
      if (!barRef.current?.contains(e.target as Node)) setOpen(null)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  useEffect(() => {
    if (!focusReq) return
    const top = barRef.current?.children[focusReq.menu] as HTMLElement | undefined
    const entries = entriesOf(top)
    const target = focusReq.entry === 'first' ? entries[0] : entries[entries.length - 1]
    target?.focus()
    setFocusReq(null)
  }, [focusReq])

  const openMenu = (index: number, entry?: 'first' | 'last') => {
    setOpen(index)
    if (entry) setFocusReq({ menu: index, entry })
  }

  const onKeyDown = (e: KeyboardEvent<HTMLLIElement>, index: number) => {
    const li = e.currentTarget
    const entries = entriesOf(li)
    const pos = entries.indexOf(document.activeElement as HTMLElement)
    const tops = Array.from(barRef.current?.children ?? []) as HTMLElement[]

    switch (e.key) {
      case 'Enter':
      case ' ':
        e.preventDefault()
        if (pos >= 0) entries[pos].click()
        else openMenu(index, 'first')
        break
      case 'ArrowDown':
        e.preventDefault()
        if (open !== index) openMenu(index, 'first')
        else if (entries.length) entries[(pos + 1) % entries.length].focus()
        break
      case 'ArrowUp':
        e.preventDefault()
        if (open !== index) openMenu(index, 'last')
        else if (entries.length) entries[(pos - 1 + entries.length) % entries.length].focus()
        break
      case 'ArrowRight':
      case 'ArrowLeft': {
        e.preventDefault()
        const next = (index + (e.key === 'ArrowRight' ? 1 : tops.length - 1)) % tops.length
        tops[next]?.focus()
        if (open !== null) openMenu(next, 'first')
        break
      }
      case 'Escape':
        setOpen(null)
        li.focus()
        break
    }
  }

  return (
    <ul role="menubar" aria-label={ariaLabel} ref={barRef}>
      {menus.map((menu, index) => (
        <li
          key={menu.id}
          role="menuitem"
          tabIndex={0}
          aria-haspopup="true"
          aria-expanded={open === index}
          onMouseDown={(e) => {
            if ((e.target as HTMLElement).closest('[role=menu]')) return
            e.preventDefault()
            setOpen(open === index ? null : index)
            e.currentTarget.focus()
          }}
          onMouseEnter={() => {
            if (open !== null && open !== index) setOpen(index)
          }}
          onKeyDown={(e) => onKeyDown(e, index)}
        >
          <span className="menu-label">{menu.label}</span>
          <ul role="menu">
            {menu.items.map((item) =>
              item.type === 'separator' ? (
                <li key={item.id} role="separator" />
              ) : (
                <li
                  key={item.id}
                  role={item.kind === 'radio' ? 'menuitemradio' : item.kind === 'check' ? 'menuitemcheckbox' : 'menuitem'}
                  tabIndex={-1}
                  aria-checked={item.kind ? Boolean(item.checked) : undefined}
                  aria-disabled={item.disabled || undefined}
                  data-shortcut={item.shortcut}
                  onMouseEnter={(e) => e.currentTarget.focus()}
                  onClick={(e) => {
                    e.stopPropagation()
                    if (item.disabled) return
                    setOpen(null)
                    item.onSelect()
                  }}
                >
                  {item.label}
                </li>
              )
            )}
          </ul>
        </li>
      ))}
    </ul>
  )
}
