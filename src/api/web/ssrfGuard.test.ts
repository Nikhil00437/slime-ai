import { describe, it, expect } from 'vitest';
import { isPublicHttpUrl } from './ssrfGuard';

describe('isPublicHttpUrl', () => {
  describe('scheme validation', () => {
    it('rejects non-http(s) schemes', () => {
      expect(isPublicHttpUrl('ftp://example.com')).toBe(false);
      expect(isPublicHttpUrl('file:///etc/passwd')).toBe(false);
      expect(isPublicHttpUrl('javascript:alert(1)')).toBe(false);
      expect(isPublicHttpUrl('data:text/plain,hello')).toBe(false);
    });

    it('rejects empty / malformed input', () => {
      expect(isPublicHttpUrl('')).toBe(false);
      expect(isPublicHttpUrl('not-a-url')).toBe(false);
    });

    it('accepts http URLs', () => {
      expect(isPublicHttpUrl('http://example.com')).toBe(true);
    });

    it('accepts https URLs', () => {
      expect(isPublicHttpUrl('https://example.com/path?q=1')).toBe(true);
    });
  });

  describe('hostname validation', () => {
    it('rejects empty hostname', () => {
      expect(isPublicHttpUrl('http://')).toBe(false);
    });
  });

  describe('loopback blocking', () => {
    it('blocks "localhost"', () => {
      expect(isPublicHttpUrl('http://localhost/path')).toBe(false);
      expect(isPublicHttpUrl('http://localhost:11434/api')).toBe(false);
    });

    it('blocks the literal loopback IPv4 (127.0.0.0/8)', () => {
      expect(isPublicHttpUrl('http://127.0.0.1/')).toBe(false);
      expect(isPublicHttpUrl('http://127.0.0.53:53/')).toBe(false);
      expect(isPublicHttpUrl('http://127.255.255.255/')).toBe(false);
    });

    it('blocks the IPv6 loopback (::1)', () => {
      expect(isPublicHttpUrl('http://[::1]/')).toBe(false);
    });
  });

  describe('RFC1918 private network blocking', () => {
    it('blocks 10.0.0.0/8', () => {
      expect(isPublicHttpUrl('http://10.0.0.1/')).toBe(false);
      expect(isPublicHttpUrl('http://10.255.255.255/')).toBe(false);
    });

    it('blocks 172.16.0.0/12', () => {
      expect(isPublicHttpUrl('http://172.16.0.1/')).toBe(false);
      expect(isPublicHttpUrl('http://172.31.255.255/')).toBe(false);
    });

    it('blocks 192.168.0.0/16', () => {
      expect(isPublicHttpUrl('http://192.168.0.1/')).toBe(false);
      expect(isPublicHttpUrl('http://192.168.1.1/')).toBe(false);
    });
  });

  describe('carrier-grade NAT blocking', () => {
    it('blocks 100.64.0.0/10', () => {
      expect(isPublicHttpUrl('http://100.64.0.1/')).toBe(false);
      expect(isPublicHttpUrl('http://100.127.255.255/')).toBe(false);
      expect(isPublicHttpUrl('http://100.63.255.255/')).toBe(true);
      expect(isPublicHttpUrl('http://100.128.0.1/')).toBe(true);
    });
  });

  describe('link-local and metadata blocking', () => {
    it('blocks the cloud metadata endpoint (169.254.169.254)', () => {
      expect(isPublicHttpUrl('http://169.254.169.254/latest/meta-data/')).toBe(false);
    });

    it('blocks any 169.254.0.0/16 link-local address', () => {
      expect(isPublicHttpUrl('http://169.254.0.1/')).toBe(false);
    });

    it('blocks the "metadata" hostname alias', () => {
      expect(isPublicHttpUrl('http://metadata/')).toBe(false);
      expect(isPublicHttpUrl('http://metadata.google.internal/')).toBe(false);
    });
  });

  describe('reserved TLD blocking', () => {
    it('blocks .local hostnames', () => {
      expect(isPublicHttpUrl('http://router.local/')).toBe(false);
    });

    it('blocks .localhost hostnames', () => {
      expect(isPublicHttpUrl('http://something.localhost/')).toBe(false);
    });

    it('blocks .internal hostnames', () => {
      expect(isPublicHttpUrl('http://api.internal/')).toBe(false);
    });
  });

  describe('IPv6 private range blocking', () => {
    it('blocks fc00::/7 (unique local addresses)', () => {
      expect(isPublicHttpUrl('http://[fc00::1]/')).toBe(false);
      expect(isPublicHttpUrl('http://[fd00::1]/')).toBe(false);
    });

    it('blocks fe80::/10 (link-local)', () => {
      expect(isPublicHttpUrl('http://[fe80::1]/')).toBe(false);
    });
  });

  describe('public IPs allowed', () => {
    it('allows a public IPv4', () => {
      expect(isPublicHttpUrl('http://8.8.8.8/')).toBe(true);
    });

    it('allows a public hostname', () => {
      expect(isPublicHttpUrl('https://github.com/user/repo')).toBe(true);
    });
  });

  describe('case-insensitivity', () => {
    it('treats "LOCALHOST" as loopback', () => {
      expect(isPublicHttpUrl('http://LOCALHOST/')).toBe(false);
    });
  });

  describe('IPv4-mapped and IPv4-compatible IPv6', () => {
    it('blocks mapped loopback and private IPv4 tails', () => {
      expect(isPublicHttpUrl('http://[::ffff:127.0.0.1]/')).toBe(false);
      expect(isPublicHttpUrl('http://[::ffff:7f00:1]/')).toBe(false);
      expect(isPublicHttpUrl('http://[::ffff:169.254.169.254]/')).toBe(false);
      expect(isPublicHttpUrl('http://[::ffff:10.0.0.1]/')).toBe(false);
      expect(isPublicHttpUrl('http://[::ffff:192.168.1.1]/')).toBe(false);
    });

    it('blocks IPv4-compatible and unspecified addresses', () => {
      expect(isPublicHttpUrl('http://[::127.0.0.1]/')).toBe(false);
      expect(isPublicHttpUrl('http://[::10.0.0.1]/')).toBe(false);
      expect(isPublicHttpUrl('http://[::]/')).toBe(false);
    });

    it('allows public IPv4-mapped addresses', () => {
      expect(isPublicHttpUrl('http://[::ffff:8.8.8.8]/')).toBe(true);
      expect(isPublicHttpUrl('http://[2001:4860:4860::8888]/')).toBe(true);
    });
  });

  describe('trailing-dot hostnames', () => {
    it('blocks localhost. and metadata.', () => {
      expect(isPublicHttpUrl('http://localhost./')).toBe(false);
      expect(isPublicHttpUrl('http://metadata./')).toBe(false);
      expect(isPublicHttpUrl('http://metadata.google.internal./')).toBe(false);
    });

    it('blocks reserved suffixes with a trailing dot', () => {
      expect(isPublicHttpUrl('http://router.local./')).toBe(false);
      expect(isPublicHttpUrl('http://api.internal./')).toBe(false);
    });

    it('allows a public FQDN with a trailing dot', () => {
      expect(isPublicHttpUrl('http://example.com./')).toBe(true);
    });
  });

  describe('error handling', () => {
    it('returns false for unparseable URLs without throwing', () => {
      // The function should never throw — it always returns a boolean.
      expect(() => isPublicHttpUrl('http://[invalid')).not.toThrow();
    });
  });
});
