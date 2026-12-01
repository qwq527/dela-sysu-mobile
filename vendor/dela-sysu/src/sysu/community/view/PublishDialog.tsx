import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { errorMessage } from '../../../core/protocol/contract';
import { Alert } from '../../../ui/alert';
import { Button } from '../../../ui/button';
import { Checkbox } from '../../../ui/checkbox';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../ui/dialog';
import { Input } from '../../../ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../../ui/select';
import { Textarea } from '../../../ui/textarea';
import {
  communityFileCount,
  communityFileExtensions,
  communityFileLimit,
  communityTotalLimit,
  type CommunityDraft,
  type CommunityPost,
} from '../contract';
import { communityClient } from './client';

export function PublishDialog({
  close,
  published,
}: {
  close(): void;
  published(post: CommunityPost): void;
}) {
  const [fields, setFields] = useState({
    title: '',
    body: '',
    course: '',
    tags: '',
    kind: 'discussion' as CommunityDraft['kind'],
  });
  const [files, setFiles] = useState<File[]>([]);
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState('');
  const publish = useMutation({
    mutationFn: async () => {
      const tags = fields.tags
        .split(/[,，]/)
        .map((tag) => tag.trim())
        .filter(Boolean);
      if (tags.length > 5 || tags.some((tag) => tag.length > 30))
        throw new Error('最多填写 5 个标签，每个不超过 30 字');
      const attachments = await Promise.all(
        files.map(async (file) => ({
          name: file.name,
          bytes: new Uint8Array(await file.arrayBuffer()),
        })),
      );
      return communityClient.publish({
        requestId,
        ...fields,
        tags,
        attachments,
        confirmedPublic: true,
      });
    },
    onError: (cause) => setError(errorMessage(cause)),
    onSuccess: published,
  });
  const busy = publish.isPending;
  const change = (patch: Partial<typeof fields>) => {
    setFields((current) => ({ ...current, ...patch }));
    setRequestId(crypto.randomUUID());
  };
  const selectFiles = (selected: File[]) => {
    if (!selected.length) return;
    const total = selected.reduce((sum, item) => sum + item.size, 0);
    const invalid = selected.some(
      (item) =>
        !item.size ||
        item.size > communityFileLimit ||
        !communityFileExtensions.some((ext) => item.name.toLowerCase().endsWith(`.${ext}`)),
    );
    if (selected.length > communityFileCount || total > communityTotalLimit || invalid) {
      setError('请检查附件格式和大小。最多 5 个、单个不超过 20 MB、合计不超过 30 MB。');
      return;
    }
    setError('');
    setFiles(selected);
    setRequestId(crypto.randomUUID());
    setConfirmed(false);
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogContent size="xl" scroll aria-busy={busy}>
        <DialogHeader>
          <DialogTitle>发布帖子</DialogTitle>
          <DialogClose disabled={busy} />
        </DialogHeader>
        <DialogDescription>帖子和附件对所有访客公开。请分享你有权公开的内容。</DialogDescription>
        <form
          className="mt-4 space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!confirmed || busy) return;
            setError('');
            publish.mutate();
          }}
        >
          <label className="block space-y-1 text-sm">
            <span>标题</span>
            <Input
              required
              maxLength={160}
              value={fields.title}
              disabled={busy}
              onChange={(event) => change({ title: event.target.value })}
            />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1 text-sm">
              <label htmlFor="sysu-post-kind">类型</label>
              <Select
                value={fields.kind}
                disabled={busy}
                onValueChange={(kind: CommunityDraft['kind']) => change({ kind })}
              >
                <SelectTrigger id="sysu-post-kind">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="discussion">交流帖子</SelectItem>
                  <SelectItem value="material">课程资料</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <label className="block space-y-1 text-sm">
              <span>课程（选填）</span>
              <Input
                maxLength={120}
                value={fields.course}
                disabled={busy}
                onChange={(event) => change({ course: event.target.value })}
              />
            </label>
          </div>
          <label className="block space-y-1 text-sm">
            <span>正文 / 资料说明</span>
            <Textarea
              rows={7}
              required
              maxLength={30000}
              value={fields.body}
              disabled={busy}
              onChange={(event) => change({ body: event.target.value })}
            />
          </label>
          <label className="block space-y-1 text-sm">
            <span>标签（用逗号分隔，选填）</span>
            <Input
              maxLength={154}
              value={fields.tags}
              disabled={busy}
              onChange={(event) => change({ tags: event.target.value })}
            />
          </label>
          <label className="block space-y-1 text-sm">
            <span>选择公开附件</span>
            <Input
              type="file"
              multiple
              disabled={busy}
              accept={communityFileExtensions.map((ext) => `.${ext}`).join(',')}
              onChange={(event) => {
                selectFiles(Array.from(event.currentTarget.files ?? []));
                event.currentTarget.value = '';
              }}
            />
          </label>
          <p className="text-xs text-ink-3">
            PDF、DOCX、PPTX、XLSX、TXT、MD、ZIP。最多 5 个，单个 20 MB，合计 30
            MB。重新选择将替换列表。
          </p>
          {!!files.length && (
            <ul className="space-y-1">
              {files.map((file, index) => (
                <li key={index} className="flex items-center gap-2 rounded-card bg-inset px-3 py-1">
                  <span className="min-w-0 flex-1 wrap-anywhere text-sm">
                    {file.name} · {(file.size / 1024).toFixed(1)} KB
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    disabled={busy}
                    aria-label={`移除 ${file.name}`}
                    onClick={() => {
                      setFiles((current) => current.filter((_, item) => item !== index));
                      setRequestId(crypto.randomUUID());
                    }}
                  >
                    <X />
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <label className="flex items-start gap-2 text-sm">
            <Checkbox
              checked={confirmed}
              onCheckedChange={(checked) => setConfirmed(checked === true)}
              disabled={busy}
            />
            <span>我确认有权公开帖子内容与附件。</span>
          </label>
          {error && <Alert role="alert">{error}</Alert>}
          <DialogFooter>
            <Button type="button" variant="secondary" disabled={busy} onClick={close}>
              取消
            </Button>
            <Button
              type="submit"
              disabled={busy || !confirmed || !fields.title.trim() || !fields.body.trim()}
            >
              {busy ? '正在发布' : '公开发布'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
