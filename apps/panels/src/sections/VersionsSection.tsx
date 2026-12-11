import { useState } from 'react';
import type { VersionEntry } from '@lastmc/contracts';
import { apiSend, PanelApiError } from '../api';
import type { Overview } from '../types';
import { Button, Card, Empty, useToast } from '../ui';

export function VersionsSection({ overview, onChange }: { overview: Overview; onChange: (n: Overview) => void }) {
  const toast = useToast();
  const [items, setItems] = useState<VersionEntry[]>(overview.versions);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);

  const update = (id: string, patch: Partial<VersionEntry>) =>
    setItems((prev) => prev.map((v) => (v.id === id ? { ...v, ...patch } : v)));

  const add = () => {
    const id = draft.trim();
    if (!/^[0-9][0-9a-zA-Z._-]*$/.test(id)) {
      toast.push('err', 'Sürüm kimliği sayı ile başlamalı (örn. 1.21.11)');
      return;
    }
    if (items.some((v) => v.id === id)) {
      toast.push('err', 'Bu sürüm zaten listede');
      return;
    }
    setItems((prev) => [...prev, { id, label: id, active: true, recommended: false }]);
    setDraft('');
  };

  const save = async () => {
    setBusy(true);
    try {
      const res = await apiSend<{ versions: VersionEntry[] }>('/api/v1/admin/versions', 'PUT', { versions: items });
      onChange({ ...overview, versions: res.versions });
      setItems(res.versions);
      toast.push('ok', 'Sürüm listesi kaydedildi');
    } catch (err) {
      toast.push('err', err instanceof PanelApiError ? err.message : 'Kaydedilemedi');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="Minecraft sürümleri" subtitle="Launcher'da görünen sürümler. Pasif sürümler indirilemez.">
      {items.length === 0 ? (
        <Empty>Henüz sürüm yok.</Empty>
      ) : (
        <div className="table">
          <div className="table-head">
            <span>Sürüm</span>
            <span>Aktif</span>
            <span>Önerilen</span>
            <span />
          </div>
          {items.map((v) => (
            <div className="table-row" key={v.id}>
              <input
                value={v.label}
                onChange={(e) => update(v.id, { label: e.target.value })}
                maxLength={60}
                aria-label={`${v.id} etiketi`}
              />
              <input
                type="checkbox"
                checked={v.active}
                onChange={(e) => update(v.id, { active: e.target.checked })}
                aria-label={`${v.id} aktif`}
              />
              <input
                type="checkbox"
                checked={v.recommended}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setItems((prev) =>
                    prev.map((item) =>
                      item.id === v.id ? { ...item, recommended: checked } : checked ? { ...item, recommended: false } : item,
                    ),
                  );
                }}
                aria-label={`${v.id} önerilen`}
              />
              <button
                className="icon-btn"
                onClick={() => setItems((prev) => prev.filter((item) => item.id !== v.id))}
                aria-label={`${v.id} sil`}
              >
                ×
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="add-row">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="1.21.11"
          onKeyDown={(e) => {
            if (e.key === 'Enter') add();
          }}
        />
        <Button variant="subtle" onClick={add}>Sürüm ekle</Button>
      </div>

      <div className="actions">
        <Button onClick={() => void save()} loading={busy}>Kaydet</Button>
      </div>
    </Card>
  );
}
