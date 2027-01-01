import assert from 'node:assert/strict'
import test from 'node:test'
import { contactForm } from '../src/lib/contact.ts'

test('only a Google Forms answer link is published as the privacy contact', () => {
  const form = 'https://docs.google.com/forms/d/e/1FAIpQLSexample_-1/viewform'
  assert.equal(contactForm(` ${form}?usp=sf_link&entry.1=private `), form)
  assert.equal(contactForm('https://forms.gle/AbCd1234'), 'https://forms.gle/AbCd1234')
  for (const value of [undefined, '', 'someone@example.com', 'mailto:someone@example.com', 'javascript:alert(1)', 'http://forms.gle/AbCd1234', 'https://forms.gle/',
    'https://docs.google.com/forms/d/example/edit', 'https://docs.google.com/document/d/example/edit', 'https://docs.google.com.example.com/forms/d/e/x/viewform',
    'https://someone@forms.gle/AbCd1234', 'https://example.com/forms/d/e/x/viewform']) assert.equal(contactForm(value), undefined, String(value))
})
