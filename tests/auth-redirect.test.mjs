import assert from 'node:assert/strict'
import test from 'node:test'
import { signInProblem } from '../src/data/authRedirect.ts'

const at = (rest) => signInProblem(`https://plan.example/${rest}`)
test('sign-in redirects explain why the account was refused', () => {
  assert.equal(at('?error=access_denied&error_code=signup_disabled&error_description=Signups+not+allowed+for+this+instance'), 'not-allowed')
  assert.equal(at('#error=access_denied&error_code=signup_disabled&error_description=x'), 'not-allowed')
  assert.equal(at('?error=server_error&error_description=Signups+not+allowed+for+this+instance'), 'not-allowed')
  assert.equal(at('?error=access_denied&error_code=user_banned'), 'not-allowed')
  assert.equal(at('?error=access_denied&error_description=The+user+denied+access'), 'cancelled')
  assert.equal(at('?error=server_error&error_code=unexpected_failure'), 'failed')
  assert.equal(at('?code=abc'), null)
  assert.equal(at(''), null)
})
