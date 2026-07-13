// Test file for validate-url.ts
// Run with: deno test supabase/functions/_shared/validate-url.test.ts --allow-env

import { assertEquals, assertThrows } from 'https://deno.land/std@0.168.0/testing/asserts.ts';
import { validateUrl, SsrfError } from './validate-url.ts';

// --- BLOCKED URLs ---

Deno.test('blocks localhost', () => {
  assertThrows(() => validateUrl('https://localhost/path'), SsrfError);
});

Deno.test('blocks 127.0.0.1', () => {
  assertThrows(() => validateUrl('https://127.0.0.1/path'), SsrfError);
});

Deno.test('blocks 10.x private IP', () => {
  assertThrows(() => validateUrl('https://10.0.0.1/secret'), SsrfError);
});

Deno.test('blocks 172.16.x private IP', () => {
  assertThrows(() => validateUrl('https://172.16.0.1/secret'), SsrfError);
});

Deno.test('blocks 192.168.x private IP', () => {
  assertThrows(() => validateUrl('https://192.168.1.1/admin'), SsrfError);
});

Deno.test('blocks AWS metadata endpoint', () => {
  assertThrows(() => validateUrl('https://169.254.169.254/latest/meta-data/'), SsrfError);
});

Deno.test('blocks GCP metadata endpoint', () => {
  assertThrows(() => validateUrl('https://metadata.google.internal/'), SsrfError);
});

Deno.test('blocks HTTP scheme by default', () => {
  assertThrows(() => validateUrl('http://example.com/page'), SsrfError);
});

Deno.test('blocks FTP scheme', () => {
  assertThrows(() => validateUrl('ftp://example.com/file'), SsrfError);
});

Deno.test('blocks file scheme', () => {
  assertThrows(() => validateUrl('file:///etc/passwd'), SsrfError);
});

Deno.test('blocks URLs with credentials', () => {
  assertThrows(() => validateUrl('https://user:pass@example.com/'), SsrfError);
});

Deno.test('blocks invalid URL', () => {
  assertThrows(() => validateUrl('not-a-url'), SsrfError);
});

Deno.test('blocks IPv6 loopback', () => {
  assertThrows(() => validateUrl('https://[::1]/path'), SsrfError);
});

Deno.test('blocks AWS ECS metadata', () => {
  assertThrows(() => validateUrl('https://169.254.170.2/v2/credentials'), SsrfError);
});

// --- ALLOWED URLs ---

Deno.test('allows valid HTTPS URL', () => {
  const url = validateUrl('https://example.com/page');
  assertEquals(url.hostname, 'example.com');
});

Deno.test('allows HTTPS with public IP', () => {
  const url = validateUrl('https://8.8.8.8/dns');
  assertEquals(url.hostname, '8.8.8.8');
});

Deno.test('allows HTTP when allowHttp is true', () => {
  const url = validateUrl('http://example.com/page', { allowHttp: true });
  assertEquals(url.protocol, 'http:');
});

Deno.test('allows HTTPS with port', () => {
  const url = validateUrl('https://example.com:8443/api');
  assertEquals(url.port, '8443');
});
