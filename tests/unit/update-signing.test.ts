import { generateKeyPairSync, sign } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { canonicalPayload } from '@lastmc/shared/node';
import { updateSignatureFields, type UpdateManifest } from '@lastmc/contracts';
import { compareVersions, verifyManifestSignature } from '@lastmc/update-client';

/** Test için Ed25519 anahtar çifti (yalnızca bellekte). */
function makeKeyPair() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const rawPublic = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32);
  return {
    publicKeyB64: rawPublic.toString('base64'),
    sign: (payload: string) =>
      sign(null, Buffer.from(payload, 'utf8'), privateKey).toString('base64'),
  };
}

function manifest(overrides: Partial<UpdateManifest> = {}): UpdateManifest {
  return {
    schemaVersion: 1,
    version: '1.0.2',
    minimum_supported_version: '1.0.0',
    mandatory: false,
    release_notes: 'test',
    published_at: '2026-01-01T00:00:00.000Z',
    windows: {
      url: 'https://panel.lastmc.com.tr/media/releases/LastMC-Setup-1.0.2.exe',
      sha256: 'b'.repeat(64),
      signature: '',
      signature_algorithm: 'ed25519',
      size: 1234,
    },
    ...overrides,
  };
}

describe('sürüm karşılaştırma', () => {
  it('doğru sıralama yapar', () => {
    expect(compareVersions('1.0.1', '1.0.2')).toBeLessThan(0);
    expect(compareVersions('1.2.0', '1.1.9')).toBeGreaterThan(0);
    expect(compareVersions('1.0.0', '1.0.0')).toBe(0);
    expect(compareVersions('bozuk', '1.0.0')).toBeLessThan(0);
  });
});

describe('manifest imza doğrulama', () => {
  it('doğru imzayı kabul eder', () => {
    const keys = makeKeyPair();
    const base = manifest();
    const payload = canonicalPayload(
      updateSignatureFields({
        version: base.version,
        minimum_supported_version: base.minimum_supported_version,
        mandatory: base.mandatory,
        sha256: base.windows.sha256,
        published_at: base.published_at,
      }),
    );
    const signed = manifest({ windows: { ...base.windows, signature: keys.sign(payload) } });
    expect(verifyManifestSignature(signed, keys.publicKeyB64)).toBe(true);
  });

  it('içerik değişirse imza geçersiz olur', () => {
    const keys = makeKeyPair();
    const base = manifest();
    const payload = canonicalPayload(
      updateSignatureFields({
        version: base.version,
        minimum_supported_version: base.minimum_supported_version,
        mandatory: base.mandatory,
        sha256: base.windows.sha256,
        published_at: base.published_at,
      }),
    );
    const signed = manifest({ windows: { ...base.windows, signature: keys.sign(payload) } });
    const tampered = { ...signed, version: '9.9.9' };
    expect(verifyManifestSignature(tampered, keys.publicKeyB64)).toBe(false);
  });

  it('yanlış public key ile doğrulanmaz', () => {
    const keys = makeKeyPair();
    const other = makeKeyPair();
    const base = manifest();
    const payload = canonicalPayload(
      updateSignatureFields({
        version: base.version,
        minimum_supported_version: base.minimum_supported_version,
        mandatory: base.mandatory,
        sha256: base.windows.sha256,
        published_at: base.published_at,
      }),
    );
    const signed = manifest({ windows: { ...base.windows, signature: keys.sign(payload) } });
    expect(verifyManifestSignature(signed, other.publicKeyB64)).toBe(false);
  });
});
