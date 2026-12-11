import { useState } from 'react';
import type { Announcement } from '@lastmc/contracts';
import { apiSend, apiUpload, PanelApiError } from '../api';
import type { Overview } from '../types';
import { Button, Card, Empty, Field, Modal, StatusPill, Toggle, useConfirm, useToast } from '../ui';

interface Draft {
  id?: string;
  title: string;
  description: string;
  imageUrl: string;
  published: boolean;
  startsAt: string;
  endsAt: string;
}

const emptyDraft: Draft = { title: '', description: '', imageUrl: '', published: true, startsAt: '', endsAt: '' };

function toLocalInput(value: string | null): string {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function AnnouncementsSection({ overview, onChange }: { overview: Overview; onChange: (n: Overview) => void }) {
  const toast = useToast();
  const { confirm, element: confirmEl } = useConfirm();
  const [list, setList] = useState<Announcement[]>(overview.announcements);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);

  const startEdit = (a?: Announcement) => {
    setDraft(
      a
        ? {
            id: a.id,
            title: a.title,
            description: a.description,
            imageUrl: a.imageUrl ?? '',
            published: a.published,
            startsAt: toLocalInput(a.startsAt),
            endsAt: toLocalInput(a.endsAt),
          }
        : { ...emptyDraft },
    );
  };

  const uploadImage = async (file: File) => {
    setUploading(true);
    try {
      const res = await apiUpload<{ url: string }>('/api/v1/admin/uploads', file);
      setDraft((d) => (d ? { ...d, imageUrl: res.url } : d));
      toast.push('ok', 'Görsel yüklendi');
    } catch (err) {
      toast.push('err', err instanceof PanelApiError ? err.message : 'Yükleme başarısız');
    } finally {
      setUploading(false);
    }
  };

  const save = async () => {
    if (!draft) return;
    if (!draft.title.trim()) {
      toast.push('err', 'Başlık zorunlu');
      return;
    }
    setBusy(true);
    try {
      const payload = {
        id: draft.id,
        title: draft.title.trim(),
        description: draft.description,
        imageUrl: draft.imageUrl || null,
        published: draft.published,
        startsAt: draft.startsAt ? new Date(draft.startsAt).toISOString() : null,
        endsAt: draft.endsAt ? new Date(draft.endsAt).toISOString() : null,
      };
      const res = await apiSend<{ announcement: Announcement }>('/api/v1/admin/announcements', 'POST', payload);
      const next = draft.id
        ? list.map((a) => (a.id === res.announcement.id ? res.announcement : a))
        : [res.announcement, ...list];
      setList(next);
      onChange({ ...overview, announcements: next });
      setDraft(null);
      toast.push('ok', 'Duyuru kaydedildi');
    } catch (err) {
      toast.push('err', err instanceof PanelApiError ? err.message : 'Kaydedilemedi');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    if (!(await confirm('Bu duyuru silinsin mi?'))) return;
    try {
      await apiSend(`/api/v1/admin/announcements/${id}`, 'DELETE');
      const next = list.filter((a) => a.id !== id);
      setList(next);
      onChange({ ...overview, announcements: next });
      toast.push('ok', 'Duyuru silindi');
    } catch (err) {
      toast.push('err', err instanceof PanelApiError ? err.message : 'Silinemedi');
    }
  };

  return (
    <Card
      title="Duyurular"
      subtitle="Yayınlanan duyurular launcher ana ekranında görünür."
      actions={<Button onClick={() => startEdit()}>Yeni duyuru</Button>}
    >
      {list.length === 0 ? (
        <Empty>Henüz duyuru yok.</Empty>
      ) : (
        <div className="announce-list">
          {list.map((a) => (
            <article className="announce-row" key={a.id}>
              {a.imageUrl ? <img src={a.imageUrl} alt="" /> : <div className="announce-ph" />}
              <div className="announce-main">
                <div className="announce-title">
                  <strong>{a.title}</strong>
                  {a.published ? <StatusPill tone="ok">YAYINDA</StatusPill> : <StatusPill tone="muted">TASLAK</StatusPill>}
                </div>
                <p className="muted">{a.description || '—'}</p>
                <small className="muted">
                  {a.startsAt ? new Date(a.startsAt).toLocaleString('tr-TR') : 'başlangıç yok'} ·{' '}
                  {a.endsAt ? new Date(a.endsAt).toLocaleString('tr-TR') : 'bitiş yok'}
                </small>
              </div>
              <div className="row-actions">
                <Button variant="ghost" onClick={() => startEdit(a)}>Düzenle</Button>
                <Button variant="danger" onClick={() => void remove(a.id)}>Sil</Button>
              </div>
            </article>
          ))}
        </div>
      )}

      {draft && (
        <Modal
          title={draft.id ? 'Duyuruyu düzenle' : 'Yeni duyuru'}
          onClose={() => setDraft(null)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setDraft(null)}>Vazgeç</Button>
              <Button onClick={() => void save()} loading={busy}>Kaydet</Button>
            </>
          }
        >
          <Field label="Başlık">
            <input value={draft.title} maxLength={120} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
          </Field>
          <Field label="Açıklama">
            <textarea
              rows={4}
              maxLength={4000}
              value={draft.description}
              onChange={(e) => setDraft({ ...draft, description: e.target.value })}
            />
          </Field>
          <Field label="Görsel" hint="PNG/JPEG/WEBP, en fazla 200 MB">
            <div className="upload-row">
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void uploadImage(file);
                }}
              />
              {uploading && <small className="muted">yükleniyor…</small>}
              {draft.imageUrl && <img className="thumb" src={draft.imageUrl} alt="" />}
            </div>
          </Field>
          <div className="grid-2">
            <Field label="Başlangıç" hint="boş = hemen">
              <input
                type="datetime-local"
                value={draft.startsAt}
                onChange={(e) => setDraft({ ...draft, startsAt: e.target.value })}
              />
            </Field>
            <Field label="Bitiş" hint="boş = süresiz">
              <input
                type="datetime-local"
                value={draft.endsAt}
                onChange={(e) => setDraft({ ...draft, endsAt: e.target.value })}
              />
            </Field>
          </div>
          <Toggle
            checked={draft.published}
            onChange={(v) => setDraft({ ...draft, published: v })}
            label="Yayında"
          />
        </Modal>
      )}
      {confirmEl}
    </Card>
  );
}
