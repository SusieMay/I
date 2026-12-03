import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MenuBar, type MenuDef } from './Win95'

function setup() {
  const onRefresh = vi.fn()
  const onLogout = vi.fn()
  const menus: MenuDef[] = [
    {
      id: 'file',
      label: 'Plik',
      items: [
        { type: 'item', id: 'refresh', label: 'Odśwież', onSelect: onRefresh },
        { type: 'separator', id: 's' },
        { type: 'item', id: 'off', label: 'Wylogowany', onSelect: vi.fn(), disabled: true },
        { type: 'item', id: 'logout', label: 'Wyloguj', onSelect: onLogout },
      ],
    },
    {
      id: 'view',
      label: 'Widok',
      items: [{ type: 'item', id: 'a', label: 'Portfel', kind: 'radio', checked: true, onSelect: vi.fn() }],
    },
  ]
  render(<MenuBar menus={menus} ariaLabel="Menu główne" />)
  return { onRefresh, onLogout }
}

const bar = () => screen.getByRole('menubar', { hidden: true })
const topItem = (name: string) =>
  Array.from(bar().children).find((li) => li.querySelector('.menu-label')?.textContent === name) as HTMLElement

describe('MenuBar', () => {
  it('otwiera menu kliknięciem i wykonuje akcję pozycji', async () => {
    const { onLogout } = setup()
    const user = userEvent.setup()
    const file = topItem('Plik')
    expect(file.getAttribute('aria-expanded')).toBe('false')

    await user.pointer({ keys: '[MouseLeft>]', target: file.querySelector('.menu-label') as Element })
    expect(file.getAttribute('aria-expanded')).toBe('true')

    await user.click(screen.getByText('Wyloguj', { selector: 'li' }))
    expect(onLogout).toHaveBeenCalledTimes(1)
    expect(file.getAttribute('aria-expanded')).toBe('false')
  })

  it('nie wykonuje akcji pozycji wyłączonej', async () => {
    setup()
    const user = userEvent.setup()
    await user.pointer({ keys: '[MouseLeft>]', target: topItem('Plik').querySelector('.menu-label') as Element })
    const disabled = screen.getByText('Wylogowany', { selector: 'li' })
    expect(disabled.getAttribute('aria-disabled')).toBe('true')
    await user.click(disabled)
    // menu pozostaje otwarte, bo nic nie zostało wybrane
    expect(topItem('Plik').getAttribute('aria-expanded')).toBe('true')
  })

  it('obsługuje klawiaturę: strzałka w dół otwiera, Enter wybiera, Esc zamyka, strzałki w bok zmieniają menu', async () => {
    const { onRefresh } = setup()
    const user = userEvent.setup()
    const file = topItem('Plik')
    file.focus()

    await user.keyboard('{ArrowDown}')
    expect(file.getAttribute('aria-expanded')).toBe('true')
    expect(document.activeElement?.textContent).toBe('Odśwież')

    await user.keyboard('{Enter}')
    expect(onRefresh).toHaveBeenCalledTimes(1)
    expect(file.getAttribute('aria-expanded')).toBe('false')

    file.focus()
    await user.keyboard('{ArrowDown}{Escape}')
    expect(file.getAttribute('aria-expanded')).toBe('false')

    await user.keyboard('{ArrowDown}{ArrowRight}')
    expect(topItem('Widok').getAttribute('aria-expanded')).toBe('true')
  })

  it('oznacza wybraną pozycję radio przez aria-checked', () => {
    setup()
    expect(screen.getByRole('menuitemradio', { hidden: true }).getAttribute('aria-checked')).toBe('true')
  })
})
