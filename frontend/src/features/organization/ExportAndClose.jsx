import { useState } from 'react';
import { organizationApi } from '../../api/organization.js';
import Button from '../../components/ui/button.jsx';
import { Card } from '../../components/ui/card.jsx';
import Input from '../../components/ui/input.jsx';
import { t } from '../../i18n/locale.js';
import { ConfirmDialog } from '../assessment/parts.jsx';
import { useAction } from '../assessment/use-request.js';

function saveJson(data, name) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  // Some browsers read the address a moment after the press.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** The last things an Organization Admin does: take the organization's data out, and close it. */
export default function ExportAndClose({ orgId, name, onNotice }) {
  const [open, setOpen] = useState(null);
  const [form, setForm] = useState({ password: '', reason: '', name: '' });
  const [missing, setMissing] = useState('');
  const action = useAction();
  const set = (field) => (event) => setForm((current) => ({ ...current, [field]: event.target.value }));
  const show = (what) => { action.clear(); setMissing(''); setForm({ password: '', reason: '', name: '' }); setOpen(what); };

  async function confirm() {
    const incomplete = !form.password || (open === 'close' && (!form.reason.trim() || !form.name.trim()));
    setMissing(incomplete ? t('Hãy điền đủ các ô.') : '');
    if (incomplete) return;
    if (open === 'export') {
      const data = await action.run(() => organizationApi.exportData(orgId, { stepUpPassword: form.password }));
      if (!data) return;
      saveJson(data, `learnloop-${data.exportedAt.slice(0, 10)}.json`);
      setOpen(null);
      onNotice(t('Đã tải dữ liệu tổ chức.'));
      return;
    }
    const closed = await action.run(() => organizationApi.close(orgId, { confirmName: form.name.trim(), reason: form.reason.trim(), stepUpPassword: form.password }));
    // The organization is gone from every menu, so the app starts again from the personal workspace.
    if (closed) window.location.assign('/app');
  }

  const password = <label className="field"><span>{t('Mật khẩu của bạn')}</span><Input type="password" name="org_step_up" autoComplete="current-password" required maxLength={128} value={form.password} onChange={set('password')} /></label>;
  return (
    <Card className="content-card grid gap-5">
      <section className="grid gap-2">
        <h2 className="mt-0">{t('Xuất dữ liệu tổ chức')}</h2>
        <p className="muted-copy text-sm">{t('Tải một tệp JSON gồm thành viên, đơn vị, chương trình, lớp, đề, tài liệu học, đề xuất và kết quả cải tiến. Tệp có tên và email thành viên nên hãy cất giữ cẩn thận.')}</p>
        <p className="muted-copy text-sm">{t('Không gồm bài làm, nhật ký, check-in, phản hồi và bài cộng đồng vì những phần đó thuộc về người viết; tệp đính kèm chỉ có tên.')}</p>
        <Button variant="secondary" className="justify-self-start" onClick={() => show('export')}>{t('Xuất dữ liệu')}</Button>
      </section>
      <section className="grid gap-2 border-t border-hairline pt-5">
        <h2 className="mt-0">{t('Đóng tổ chức')}</h2>
        <p className="muted-copy text-sm">{t('Mọi thành viên được báo và không vào được tổ chức nữa. Lời mời đang chờ bị hủy. Không gian cá nhân của từng người vẫn dùng bình thường.')}</p>
        <p className="muted-copy text-sm">{t('Dữ liệu được giữ ít nhất 90 ngày; trong thời gian đó Quản trị nền tảng mở lại được. Hãy xuất dữ liệu trước khi đóng.')}</p>
        <Button variant="danger" className="justify-self-start" onClick={() => show('close')}>{t('Đóng tổ chức')}</Button>
      </section>
      <ConfirmDialog
        open={open === 'export'} title={t('Xuất dữ liệu tổ chức')} description={t('Mỗi lần xuất được ghi vào nhật ký của tổ chức.')}
        confirmLabel={t('Xuất dữ liệu')} busy={action.busy} error={action.error} onConfirm={confirm} onClose={() => setOpen(null)}
      >
        <div className="grid gap-3">{password}{missing && <p className="text-sm text-red-700" role="alert">{missing}</p>}</div>
      </ConfirmDialog>
      <ConfirmDialog
        open={open === 'close'} danger title={t('Đóng {name}?', { name })} description={t('Bạn cũng sẽ không vào được tổ chức này nữa.')}
        confirmLabel={t('Đóng tổ chức')} busy={action.busy} error={action.error} onConfirm={confirm} onClose={() => setOpen(null)}
      >
        <div className="grid gap-3">
          <label className="field"><span>{t('Lý do')}</span><Input name="org_close_reason" required maxLength={500} value={form.reason} onChange={set('reason')} /></label>
          <label className="field"><span>{t('Gõ lại tên tổ chức')}</span><Input name="org_close_name" required maxLength={200} autoComplete="off" value={form.name} onChange={set('name')} /><small className="text-muted">{name}</small></label>
          {password}
          {missing && <p className="text-sm text-red-700" role="alert">{missing}</p>}
        </div>
      </ConfirmDialog>
    </Card>
  );
}
