import { describe, it, expect } from 'vitest';
import { validateFile, DEFAULT_FILE_CONFIG } from './fileUploadValidation';

function fakeFile(name: string, type: string, size = 1): File {
  return { name, type, size } as File;
}

describe('validateFile', () => {
  it('blocks executables disguised with a trailing space', () => {
    expect(validateFile(fakeFile('evil.exe ', 'application/octet-stream')).valid).toBe(false);
  });

  it('blocks executables disguised with a trailing dot', () => {
    expect(validateFile(fakeFile('evil.exe.', 'application/octet-stream')).valid).toBe(false);
  });

  it('blocks executables disguised with a null byte', () => {
    expect(validateFile(fakeFile('evil.exe\x00.png', 'image/png')).valid).toBe(false);
  });

  it('blocks blocked extensions case-insensitively', () => {
    expect(validateFile(fakeFile('EVIL.EXE', 'application/octet-stream')).valid).toBe(false);
  });

  it('rejects SVG and HTML by default (active-content types)', () => {
    expect(DEFAULT_FILE_CONFIG.allowedTypes).not.toContain('image/svg+xml');
    expect(DEFAULT_FILE_CONFIG.allowedTypes).not.toContain('text/html');
    expect(validateFile(fakeFile('x.svg', 'image/svg+xml')).valid).toBe(false);
    expect(validateFile(fakeFile('x.html', 'text/html')).valid).toBe(false);
  });

  it('allows ordinary images and documents', () => {
    expect(validateFile(fakeFile('photo.png', 'image/png')).valid).toBe(true);
    expect(validateFile(fakeFile('notes.md', 'text/plain')).valid).toBe(true);
  });
});
