import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useUnblockUser } from '../hooks/useRelationships'

export function UnblockUserButton({
  userId,
  blockId,
  name,
}: {
  userId: string
  blockId: string
  name: string
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [expectedBlockId, setExpectedBlockId] = useState(blockId)
  const mutation = useUnblockUser()
  return (
    <>
      <Button
        variant="outline"
        onClick={() => {
          setExpectedBlockId(blockId)
          setOpen(true)
        }}
      >
        {t('chat.unblockAction')}
      </Button>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!mutation.isPending) setOpen(next)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('chat.unblockConfirmTitle', { name })}</DialogTitle>
            <DialogDescription>{t('chat.unblockConfirmDescription')}</DialogDescription>
          </DialogHeader>
          {expectedBlockId !== blockId && <p role="alert">{t('chat.blockChanged')}</p>}
          <DialogFooter>
            <Button variant="outline" disabled={mutation.isPending} onClick={() => setOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              disabled={mutation.isPending || expectedBlockId !== blockId}
              aria-busy={mutation.isPending}
              onClick={() =>
                mutation.mutate(
                  { userId, expectedBlockId },
                  {
                    onSuccess: () => {
                      setOpen(false)
                      toast.success(t('chat.userUnblocked'))
                    },
                    onError: (error) => toast.error(error.message),
                  },
                )
              }
            >
              {t(mutation.isPending ? 'common.loading' : 'chat.unblockAction')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
