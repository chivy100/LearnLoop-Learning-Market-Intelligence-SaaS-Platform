import { t } from '../../i18n/locale.js';
import { formatBytes, usageShare } from './organization-model.js';

function Meter({ label, text, share, limited }) {
  return (
    <div className="grid gap-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2"><span className="font-semibold">{label}</span><span className="text-sm text-muted tabular-nums">{text}</span></div>
      {limited && <progress className="ll-meter" data-full={share >= 100 ? 'true' : undefined} max="100" value={share} aria-label={label} />}
    </div>
  );
}

/** Seats and storage against their limits, as the server counts them. */
export default function UsageMeters({ usage }) {
  const { seats, storage } = usage;
  return (
    <div className="grid gap-4">
      <Meter
        label={t('Chỗ thành viên')}
        limited={seats.limit !== null}
        share={usageShare(seats.used, seats.limit)}
        text={seats.limit === null
          ? t('{used} thành viên, không giới hạn', { used: seats.used })
          : t('{used} trên {limit} chỗ', { used: seats.used, limit: seats.limit })}
      />
      {seats.invited > 0 && <p className="fine-print">{t('Có {count} lời mời đang chờ, mỗi lời mời giữ một chỗ.', { count: seats.invited })}</p>}
      <Meter
        label={t('Dung lượng tệp của tổ chức')}
        limited={storage.limitBytes !== null}
        share={usageShare(storage.usedBytes, storage.limitBytes)}
        text={storage.limitBytes === null
          ? t('{used}, không giới hạn', { used: formatBytes(storage.usedBytes) })
          : t('{used} trên {limit}', { used: formatBytes(storage.usedBytes), limit: formatBytes(storage.limitBytes) })}
      />
    </div>
  );
}
