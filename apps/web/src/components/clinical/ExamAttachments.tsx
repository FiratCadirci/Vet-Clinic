import { ActionIcon, Button, FileButton, Group, ScrollArea, Table, Text, Tooltip } from '@mantine/core';
import { IconDownload, IconFile, IconPhoto, IconUpload } from '@tabler/icons-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { dateTime } from '../../lib/format';
import { notifyError, notifySuccess } from '../../lib/notify';
import { attachmentContentPath, uploadAttachment, type Exam } from './examApi';
import { downloadFile } from './hooks';
import type { Attachment } from './types';
import { EmptyRow, Section } from './ui';

const MAX_BYTES = 10 * 1024 * 1024;
/** Backend yalnız PDF, JPEG ve PNG kabul eder (uzantı + içerik imzası denetlenir). */
const ACCEPT = 'image/jpeg,image/png,application/pdf';

const size = (b: number) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`);

/** Muayene ekleri (röntgen, tahlil sonucu…): multipart `file` alanıyla yükleme, yetki başlığıyla indirme. */
export function ExamAttachments({ exam, editable }: { exam: Exam; editable: boolean }) {
  const qc = useQueryClient();
  const upload = useMutation({
    mutationFn: (file: File) => uploadAttachment(exam.id, file),
    onSuccess: (a) => {
      qc.invalidateQueries({ queryKey: ['examination', exam.id] });
      notifySuccess(`${a.fileName} yüklendi`);
    },
    onError: notifyError,
  });
  const download = useMutation({
    mutationFn: (a: Attachment) => downloadFile(attachmentContentPath(a.id), a.fileName),
    onError: notifyError,
  });

  const onFile = (file: File | null) => {
    if (!file) return;
    if (file.size > MAX_BYTES) {
      notifyError('Dosya en fazla 10 MB olabilir');
      return;
    }
    upload.mutate(file);
  };

  return (
    <Section
      title="Dosyalar"
      actions={
        editable && (
          <FileButton onChange={onFile} accept={ACCEPT}>
            {(props) => (
              <Button {...props} size="xs" variant="light" leftSection={<IconUpload size={14} />} loading={upload.isPending}>
                Dosya yükle
              </Button>
            )}
          </FileButton>
        )
      }
    >
      <ScrollArea>
        <Table verticalSpacing="xs" miw={300}>
          <Table.Tbody>
            {exam.attachments.length === 0 ? (
              <EmptyRow cols={4}>Ek dosya yok (JPEG, PNG veya PDF; en fazla 10 MB)</EmptyRow>
            ) : (
              exam.attachments.map((a) => (
                <Table.Tr key={a.id}>
                  <Table.Td>
                    <Group gap={6} wrap="nowrap">
                      {a.mimeType.startsWith('image/') ? <IconPhoto size={16} /> : <IconFile size={16} />}
                      <Text size="sm">{a.fileName}</Text>
                    </Group>
                  </Table.Td>
                  <Table.Td>
                    <Text size="xs" c="dimmed">
                      {size(a.sizeBytes)}
                    </Text>
                  </Table.Td>
                  <Table.Td>
                    <Text size="xs" c="dimmed">
                      {dateTime(a.createdAt)}
                    </Text>
                  </Table.Td>
                  <Table.Td ta="right">
                    <Tooltip label="İndir">
                      <ActionIcon
                        variant="subtle"
                        aria-label="İndir"
                        loading={download.isPending && download.variables?.id === a.id}
                        onClick={() => download.mutate(a)}
                      >
                        <IconDownload size={16} />
                      </ActionIcon>
                    </Tooltip>
                  </Table.Td>
                </Table.Tr>
              ))
            )}
          </Table.Tbody>
        </Table>
      </ScrollArea>
    </Section>
  );
}
