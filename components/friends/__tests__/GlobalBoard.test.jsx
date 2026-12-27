/**
 * @jest-environment jsdom
 */
import React from 'react'
import { render, screen } from '@testing-library/react'
import GlobalBoard from '../GlobalBoard'

const t = (es) => es

describe('GlobalBoard — estados de carga, error y participación', () => {
  const baseProps = {
    lang: 'es',
    t,
    metric: 'ytd',
    api: jest.fn(),
    flash: jest.fn(),
    onChanged: jest.fn(),
    onRetry: jest.fn(),
  }

  it('no muestra el botón Participar mientras global todavía está cargando', () => {
    render(<GlobalBoard {...baseProps} global={null} loading={true} error={false} />)
    expect(screen.queryByRole('button', { name: /Participar/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /Salir/i })).toBeNull()
  })

  it('no muestra el botón Participar cuando falló la carga y muestra el aviso de error con Reintentar', () => {
    render(<GlobalBoard {...baseProps} global={null} loading={false} error="Amigos no está disponible temporalmente." />)
    expect(screen.queryByRole('button', { name: /Participar/i })).toBeNull()
    expect(screen.getByText(/Amigos no está disponible temporalmente/i)).toBeTruthy()
    expect(screen.getByRole('button', { name: /Reintentar/i })).toBeTruthy()
  })

  it('muestra Salir cuando el usuario ya participa en el ranking global', () => {
    const global = {
      optedIn: true,
      metric: 'ytd',
      total: 1,
      yourRank: 1,
      top: [{ rank: 1, pseudonym: 'Lince Rojo 10', verified: false, value: 4.5, isYou: true }],
    }
    render(<GlobalBoard {...baseProps} global={global} loading={false} error={false} />)
    expect(screen.getByRole('button', { name: /Salir/i })).toBeTruthy()
    expect(screen.getByText(/Lince Rojo 10/)).toBeTruthy()
  })

  it('muestra Participar solo cuando el servidor confirma optedIn: false', () => {
    const global = {
      optedIn: false,
      metric: 'ytd',
      total: 1,
      yourRank: null,
      top: [{ rank: 1, pseudonym: 'Lince Rojo 10', verified: false, value: 4.5, isYou: false }],
    }
    render(<GlobalBoard {...baseProps} global={global} loading={false} error={false} />)
    expect(screen.getByRole('button', { name: /Participar/i })).toBeTruthy()
  })
})
