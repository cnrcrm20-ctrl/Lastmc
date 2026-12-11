import { useState } from 'react';
import { apiSend, PanelApiError } from '../api';
import type { Overview } from '../types';
import { Button, Card, Empty, Field, Toggle, useToast } from '../ui';

interface Rank {
  id: string;
  name: string;
  color: string;
  priority: number;
  permissions: string[];
  active: boolean;
}

interface StoreItem {
  id: string;
  name: string;
  description: string;
  price: number;
  currency: 'TRY' | 'token';
  rankId: string | null;
  durationDays: number | null;
  active: boolean;
}

const slug = (value: string) =>
  value
    .toLowerCase()
    .replace(/[çğıöşü]/g, (c) => ({ ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u' })[c] ?? c)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);

export function RanksSection({ overview, onChange }: { overview: Overview; onChange: (n: Overview) => void }) {
  const toast = useToast();
  const [ranks, setRanks] = useState<Rank[]>(overview.ranks ?? []);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState({ name: '', color: '#ff5c1a', priority: 0, permissions: '' });

  const patch = (id: string, next: Partial<Rank>) => setRanks((prev) => prev.map((r) => (r.id === id ? { ...r, ...next } : r)));

  const add = () => {
    const name = draft.name.trim();
    if (!name) {
      toast.push('err', 'Rütbe adı gerekli');
      return;
    }
    const id = slug(name);
    if (ranks.some((r) => r.id === id)) {
      toast.push('err', 'Bu isimde rütbe var');
      return;
    }
    setRanks((prev) => [
      ...prev,
      {
        id,
        name,
        color: draft.color,
        priority: draft.priority,
        permissions: draft.permissions.split(',').map((p) => p.trim()).filter(Boolean),
        active: true,
      },
    ]);
    setDraft({ name: '', color: '#ff5c1a', priority: 0, permissions: '' });
  };

  const save = async () => {
    setBusy(true);
    try {
      const res = await apiSend<{ ranks: Rank[] }>('/api/v1/admin/ranks', 'PUT', { ranks });
      setRanks(res.ranks);
      onChange({ ...overview, ranks: res.ranks });
      toast.push('ok', `${res.ranks.length} rütbe kaydedildi`);
    } catch (err) {
      toast.push('err', err instanceof PanelApiError ? err.message : 'Kaydedilemedi');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack">
      <Card
        title="Rütbeler"
        subtitle="Rütbeler Supabase'de lastmc_documents (key: ranks) içinde durur. Mağaza ürünleri bu rütbelere bağlanır."
      >
        {ranks.length === 0 ? (
          <Empty>Henüz rütbe yok.</Empty>
        ) : (
          <div className="table">
            <div className="table-head" style={{ gridTemplateColumns: '1.2fr 70px 90px 1.4fr 80px' }}>
              <span>Rütbe</span>
              <span>Renk</span>
              <span>Öncelik</span>
              <span>İzinler</span>
              <span>Aktif</span>
            </div>
            {ranks.map((rank) => (
              <div className="table-row" key={rank.id} style={{ gridTemplateColumns: '1.2fr 70px 90px 1.4fr 80px' }}>
                <div>
                  <strong>{rank.name}</strong>
                  <em className="muted" style={{ display: 'block', fontSize: 11 }}>{rank.id}</em>
                </div>
                <input
                  type="color"
                  value={rank.color}
                  onChange={(e) => patch(rank.id, { color: e.target.value })}
                  aria-label={`${rank.name} rengi`}
                />
                <input
                  type="number"
                  min={0}
                  max={1000}
                  value={rank.priority}
                  onChange={(e) => patch(rank.id, { priority: Number(e.target.value) })}
                />
                <input
                  value={rank.permissions.join(', ')}
                  placeholder="gens.pvp, kit.vip"
                  onChange={(e) =>
                    patch(rank.id, { permissions: e.target.value.split(',').map((p) => p.trim()).filter(Boolean) })
                  }
                />
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <Toggle checked={rank.active} onChange={(v) => patch(rank.id, { active: v })} label="" />
                  <button className="chip" onClick={() => setRanks((prev) => prev.filter((r) => r.id !== rank.id))}>
                    Sil
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="grid-2" style={{ marginTop: 14 }}>
          <Field label="Yeni rütbe adı">
            <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="VIP" />
          </Field>
          <Field label="Renk">
            <input type="color" value={draft.color} onChange={(e) => setDraft({ ...draft, color: e.target.value })} />
          </Field>
          <Field label="Öncelik" hint="Yüksek olan önce gösterilir">
            <input
              type="number"
              min={0}
              max={1000}
              value={draft.priority}
              onChange={(e) => setDraft({ ...draft, priority: Number(e.target.value) })}
            />
          </Field>
          <Field label="İzinler" hint="Virgülle ayır">
            <input
              value={draft.permissions}
              onChange={(e) => setDraft({ ...draft, permissions: e.target.value })}
              placeholder="gens.pvp, kit.vip"
            />
          </Field>
        </div>

        <div className="row-actions">
          <Button variant="ghost" onClick={add}>
            Listeye ekle
          </Button>
          <Button onClick={() => void save()} loading={busy}>
            Kaydet
          </Button>
        </div>
      </Card>
    </div>
  );
}

export function StoreSection({ overview, onChange }: { overview: Overview; onChange: (n: Overview) => void }) {
  const toast = useToast();
  const [items, setItems] = useState<StoreItem[]>(overview.storeItems ?? []);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState({ name: '', price: 0, currency: 'TRY' as 'TRY' | 'token', rankId: '' });

  const ranks = overview.ranks ?? [];
  const patch = (id: string, next: Partial<StoreItem>) => setItems((prev) => prev.map((i) => (i.id === id ? { ...i, ...next } : i)));

  const add = () => {
    const name = draft.name.trim();
    if (!name) {
      toast.push('err', 'Ürün adı gerekli');
      return;
    }
    const id = slug(name);
    if (items.some((i) => i.id === id)) {
      toast.push('err', 'Bu isimde ürün var');
      return;
    }
    setItems((prev) => [
      ...prev,
      {
        id,
        name,
        description: '',
        price: draft.price,
        currency: draft.currency,
        rankId: draft.rankId || null,
        durationDays: 30,
        active: true,
      },
    ]);
    setDraft({ name: '', price: 0, currency: 'TRY', rankId: '' });
  };

  const save = async () => {
    setBusy(true);
    try {
      const res = await apiSend<{ storeItems: StoreItem[] }>('/api/v1/admin/store', 'PUT', { items });
      setItems(res.storeItems);
      onChange({ ...overview, storeItems: res.storeItems });
      toast.push('ok', `${res.storeItems.length} ürün kaydedildi`);
    } catch (err) {
      toast.push('err', err instanceof PanelApiError ? err.message : 'Kaydedilemedi');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack">
      <Card
        title="Mağaza"
        subtitle="Ürünler Supabase'de lastmc_documents (key: storeItems) içinde durur. Satın alma akışı henüz yok; fiyat ve rütbe bağlantısı hazır."
      >
        {items.length === 0 ? (
          <Empty>Henüz ürün yok.</Empty>
        ) : (
          <div className="table">
            <div className="table-head" style={{ gridTemplateColumns: '1.2fr 90px 90px 1fr 80px' }}>
              <span>Ürün</span>
              <span>Fiyat</span>
              <span>Para</span>
              <span>Rütbe</span>
              <span>Aktif</span>
            </div>
            {items.map((item) => (
              <div className="table-row" key={item.id} style={{ gridTemplateColumns: '1.2fr 90px 90px 1fr 80px' }}>
                <div>
                  <strong>{item.name}</strong>
                  <input
                    value={item.description}
                    placeholder="açıklama"
                    style={{ marginTop: 4 }}
                    onChange={(e) => patch(item.id, { description: e.target.value })}
                  />
                </div>
                <input
                  type="number"
                  min={0}
                  value={item.price}
                  onChange={(e) => patch(item.id, { price: Number(e.target.value) })}
                />
                <select
                  value={item.currency}
                  onChange={(e) => patch(item.id, { currency: e.target.value as 'TRY' | 'token' })}
                >
                  <option value="TRY">₺</option>
                  <option value="token">token</option>
                </select>
                <select value={item.rankId ?? ''} onChange={(e) => patch(item.id, { rankId: e.target.value || null })}>
                  <option value="">rütbe yok</option>
                  {ranks.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <Toggle checked={item.active} onChange={(v) => patch(item.id, { active: v })} label="" />
                  <button className="chip" onClick={() => setItems((prev) => prev.filter((i) => i.id !== item.id))}>
                    Sil
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="grid-2" style={{ marginTop: 14 }}>
          <Field label="Yeni ürün">
            <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="VIP 30 gün" />
          </Field>
          <Field label="Fiyat">
            <input
              type="number"
              min={0}
              value={draft.price}
              onChange={(e) => setDraft({ ...draft, price: Number(e.target.value) })}
            />
          </Field>
          <Field label="Para birimi">
            <select value={draft.currency} onChange={(e) => setDraft({ ...draft, currency: e.target.value as 'TRY' | 'token' })}>
              <option value="TRY">₺ (TRY)</option>
              <option value="token">token</option>
            </select>
          </Field>
          <Field label="Rütbe">
            <select value={draft.rankId} onChange={(e) => setDraft({ ...draft, rankId: e.target.value })}>
              <option value="">rütbe yok</option>
              {ranks.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <div className="row-actions">
          <Button variant="ghost" onClick={add}>
            Listeye ekle
          </Button>
          <Button onClick={() => void save()} loading={busy}>
            Kaydet
          </Button>
        </div>
      </Card>
    </div>
  );
}
