import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it } from 'vitest'
import { server } from '../../../test/server'
import api from '../../api/client'
import ProtectedRoute from '../../components/layout/ProtectedRoute'
import AuthProvider from './AuthProvider'
import LoginPage from './LoginPage'
import { useAuth } from './useAuth'

const ana = { _id: 'u1', userId: 'ana', name: 'Ana Admin', role: 'admin', permissions: [] }

function ItemsStub() {
  const { user } = useAuth()
  return (
    <>
      <p>Items page for {user!.name}</p>
      <button type="button" onClick={() => api.get('/items').catch(() => {})}>
        Reload items
      </button>
    </>
  )
}

// The real AuthProvider, login page and route guard; the API is faked (MSW).
function renderApp(path = '/items') {
  render(
    <AuthProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route element={<ProtectedRoute />}>
            <Route path="/" element={<p>Home page</p>} />
            <Route path="/items" element={<ItemsStub />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </AuthProvider>,
  )
}

let loginRequests: unknown[]
beforeEach(() => {
  loginRequests = []
  server.use(http.get('/api/auth/me', () => HttpResponse.json({ message: 'Not signed in' }, { status: 401 })))
})
const answerLogin = (response: () => Response) =>
  server.use(
    http.post('/api/auth/login', async ({ request }) => {
      loginRequests.push(await request.json())
      return response()
    }),
  )

async function logIn(userId: string, password: string) {
  const user = userEvent.setup()
  await user.type(await screen.findByLabelText('Username'), userId)
  await user.type(screen.getByLabelText('Password'), password)
  await user.click(screen.getByRole('button', { name: 'Log in' }))
}

describe('LoginPage', () => {
  it('asks for both fields before calling the server', async () => {
    renderApp()
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Log in' }))
    expect(screen.getByText('Enter your username')).toBeInTheDocument()
    expect(screen.getByText('Enter your password')).toBeInTheDocument()
    expect(loginRequests).toEqual([])
  })

  it('stops the username at 16 characters, the longest a user ID can be', async () => {
    renderApp()
    const field = await screen.findByLabelText('Username')
    await userEvent.setup().type(field, 'a'.repeat(40))
    expect(field).toHaveValue('a'.repeat(16))
  })

  it("shows the server's message for a wrong password and clears the password", async () => {
    answerLogin(() => HttpResponse.json({ message: 'Incorrect username or password' }, { status: 401 }))
    renderApp()
    await logIn('ana', 'wrong')
    expect(await screen.findByRole('alert')).toHaveTextContent('Incorrect username or password')
    expect(screen.getByLabelText('Password')).toHaveValue('')
    expect(screen.getByLabelText('Username')).toHaveValue('ana')
  })

  it('goes back to the page the user was opening, with the username trimmed', async () => {
    answerLogin(() => HttpResponse.json({ user: ana }))
    renderApp('/items')
    await logIn('  ana ', 'secret')
    expect(await screen.findByText('Items page for Ana Admin')).toBeInTheDocument()
    expect(loginRequests).toEqual([{ userId: 'ana', password: 'secret' }])
  })

  it('locks Log in with a countdown after too many failed attempts', async () => {
    answerLogin(() => HttpResponse.json({ message: 'Too many attempts', retryAfter: 75 }, { status: 429 }))
    renderApp()
    await logIn('ana', 'wrong')
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many failed login attempts. Please wait 1:15 before trying again.')
    expect(screen.getByRole('button', { name: 'Try again in 1:15' })).toBeDisabled()
  })

  it("says so when the server can't be reached", async () => {
    answerLogin(() => HttpResponse.error())
    renderApp()
    await logIn('ana', 'secret')
    expect(await screen.findByRole('alert')).toHaveTextContent('Cannot reach the server. Check that the API is running.')
  })
})

describe('the session', () => {
  it('is restored from the cookie on load, skipping the login page', async () => {
    server.use(http.get('/api/auth/me', () => HttpResponse.json({ user: ana })))
    renderApp('/items')
    expect(await screen.findByText('Items page for Ana Admin')).toBeInTheDocument()
  })

  it('sends a signed-in user away from the login page', async () => {
    server.use(http.get('/api/auth/me', () => HttpResponse.json({ user: ana })))
    renderApp('/login')
    expect(await screen.findByText('Home page')).toBeInTheDocument()
  })

  it('ends when any request says 401, back to the login page', async () => {
    server.use(
      http.get('/api/auth/me', () => HttpResponse.json({ user: ana })),
      http.get('/api/items', () => HttpResponse.json({ message: 'Session expired' }, { status: 401 })),
    )
    renderApp('/items')
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Reload items' }))
    expect(await screen.findByRole('button', { name: 'Log in' })).toBeInTheDocument()
  })
})
