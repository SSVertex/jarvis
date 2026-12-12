import { useEffect, useMemo, useState } from 'react';
import { getEnvSettings, saveEnvSettings, type EnvSettingGroup } from '../lib/api';

export function EnvSettingsPanel({ flash }: { flash(message: string): void }) {
  const [groups, setGroups] = useState<EnvSettingGroup[]>([]);
  const [values, setValues] = useState<Record<string, string>>({});
  const [visible, setVisible] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    let live = true;
    getEnvSettings()
      .then(settings => {
        if (!live) return;
        setGroups(settings.groups);
        setValues(Object.fromEntries(settings.groups.flatMap(group => group.fields.map(item => [item.key, item.value]))));
      })
      .catch(error => { if (live) setLoadError(error.message || 'Ayarlar okunamadı.'); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, []);

  const count = useMemo(() => groups.reduce((sum, group) => sum + group.fields.length, 0), [groups]);
  const setValue = (key: string, value: string) => setValues(current => ({ ...current, [key]: value }));

  const save = async () => {
    setSaving(true);
    try {
      const result = await saveEnvSettings(values);
      flash(result.restartManaged
        ? 'Anahtarlar kaydedildi. Yeni ayarlar uygulanıyor…'
        : 'Anahtarlar kaydedildi. Tam uygulama için Jarvis’i Python masaüstü başlatıcısından açın.');
    } catch (error) {
      flash(error instanceof Error ? error.message : 'Ayarlar kaydedilemedi.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="env-settings"><p className="muted">.env ayarları yükleniyor…</p></div>;
  if (loadError) return <div className="env-settings"><p className="muted">{loadError}</p><button className="lib-btn" onClick={() => location.reload()}>Yeniden dene</button></div>;

  return (
    <div className="env-settings">
      <p className="muted small">
        {count} ayar · Değerler bu bilgisayardaki .env dosyasına kalıcı yazılır. Gizli alanları göz simgesiyle gösterebilirsiniz.
      </p>
      {groups.map(group => (
        <section className="env-group" key={group.id}>
          <h3>{group.label}</h3>
          <div className="env-fields">
            {group.fields.map(item => {
              const value = values[item.key] ?? '';
              const label = item.key.replaceAll('_', ' ').toLocaleLowerCase('tr-TR');
              return (
                <label className="env-field" key={item.key}>
                  <span className="env-field-head">
                    <span>{label}</span>
                    <code>{item.key}</code>
                  </span>
                  {item.type === 'boolean' ? (
                    <select value={value} onChange={event => setValue(item.key, event.target.value)}>
                      <option value="">Varsayılan / tanımsız</option>
                      <option value={item.trueValue ?? 'true'}>Açık</option>
                      <option value={item.falseValue ?? 'false'}>Kapalı</option>
                    </select>
                  ) : item.type === 'multiline' ? (
                    item.secret ? (
                      <span className="env-input-row">
                        {visible[item.key] ? (
                          <textarea
                            rows={3}
                            value={value}
                            onChange={event => setValue(item.key, event.target.value)}
                            autoComplete="off"
                            spellCheck={false}
                          />
                        ) : (
                          <input
                            type="password"
                            value={value}
                            onChange={event => setValue(item.key, event.target.value)}
                            autoComplete="off"
                            spellCheck={false}
                          />
                        )}
                        <button
                          type="button"
                          className="env-reveal"
                          onClick={() => setVisible(current => ({ ...current, [item.key]: !current[item.key] }))}
                          aria-label={visible[item.key] ? `${item.key} gizle` : `${item.key} göster`}
                          title={visible[item.key] ? 'Gizle' : 'Göster'}
                        >
                          {visible[item.key] ? 'Gizle' : 'Göster'}
                        </button>
                      </span>
                    ) : (
                      <textarea
                        rows={item.key === 'USER_ABOUT' || item.key === 'TTS_STYLE' ? 3 : 2}
                        value={value}
                        onChange={event => setValue(item.key, event.target.value)}
                        autoComplete="off"
                        spellCheck={false}
                      />
                    )
                  ) : (
                    <span className="env-input-row">
                      <input
                        type={item.secret && !visible[item.key] ? 'password' : item.type === 'number' ? 'number' : 'text'}
                        value={value}
                        onChange={event => setValue(item.key, event.target.value)}
                        autoComplete="off"
                        spellCheck={false}
                        inputMode={item.type === 'number' ? 'decimal' : undefined}
                      />
                      {item.secret && (
                        <button
                          type="button"
                          className="env-reveal"
                          onClick={() => setVisible(current => ({ ...current, [item.key]: !current[item.key] }))}
                          aria-label={visible[item.key] ? `${item.key} gizle` : `${item.key} göster`}
                          title={visible[item.key] ? 'Gizle' : 'Göster'}
                        >
                          {visible[item.key] ? 'Gizle' : 'Göster'}
                        </button>
                      )}
                    </span>
                  )}
                  {item.description && <small className="muted">{item.description}</small>}
                </label>
              );
            })}
          </div>
        </section>
      ))}
      <div className="env-save-row">
        <span className="muted small">
          {'Kaydetme sonrası servisler ayarları yüklemek için yeniden başlar.'}
        </span>
        <button className="lib-btn env-save" disabled={saving} onClick={save}>
          {saving ? 'Kaydediliyor…' : 'Kaydet'}
        </button>
      </div>
    </div>
  );
}
