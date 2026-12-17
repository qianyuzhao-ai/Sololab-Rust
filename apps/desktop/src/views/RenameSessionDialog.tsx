import { useRef, useState } from "react";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Input,
} from "@sololab/ui";

interface Props {
  title: string;
  custom: boolean;
  onSave: (value: string | null) => void;
  onClose: () => void;
}

export function RenameSessionDialog({ title, custom, onSave, onClose }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(title);
  const [error, setError] = useState("");

  function save(next: string | null) {
    try {
      onSave(next);
      onClose();
    } catch {
      setError("无法保存名称，请检查本机存储空间后重试。");
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent
        className="w-[420px] gap-0 rounded-[18px] bg-oreo-base p-6"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          input.current?.focus();
          input.current?.select();
        }}
      >
        <DialogTitle>重命名聊天</DialogTitle>
        <DialogDescription className="mt-2 text-[13px]">
          名称仅在本机生效，不会被模型自动覆盖。
        </DialogDescription>
        <form
          className="mt-5"
          onSubmit={(event) => {
            event.preventDefault();
            if (value.trim()) save(value.trim());
          }}
        >
          <Input
            ref={input}
            aria-label="聊天名称"
            placeholder="输入聊天名称"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            autoComplete="off"
            className="h-9"
          />
          {error && <p role="alert" className="mt-2 text-xs text-destructive">{error}</p>}
          <div className="mt-5 flex items-center justify-end gap-2">
            {custom && (
              <Button className="mr-auto" type="button" size="sm" variant="ghost" onClick={() => save(null)}>
                恢复自动命名
              </Button>
            )}
            <Button type="button" variant="outline" size="sm" onClick={onClose}>取消</Button>
            <Button type="submit" size="sm" disabled={!value.trim()}>保存</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
