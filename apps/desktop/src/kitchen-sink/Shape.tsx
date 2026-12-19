import { useState } from "react";
import {
  Button, Card, CardContent, Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader,
  DialogTitle, Input,
} from "@sololab/ui";
import { design, extra, jobs, useReadout, variable } from "./readouts";

function Radius({ name }: { name: string }) {
  const [ref, radius] = useReadout((el) => getComputedStyle(el).borderTopLeftRadius);
  return (
    <div title={jobs["rounded-" + name]} className="min-w-0 space-y-1.5">
      <div ref={ref} className="h-14 w-20 border border-line bg-surface-panel" style={{ borderRadius: variable("radius-" + name) }} />
      <div className="break-all font-mono text-meta">{name} <span className="text-content-secondary">{radius}</span></div>
    </div>
  );
}

function NestedField() {
  return (
    <Card variant="flat">
      <CardContent>
        <label className="flex flex-col gap-2 text-caption">
          项目名称<Input defaultValue="Sololab-Rust" />
        </label>
      </CardContent>
    </Card>
  );
}

function Spacing({ name }: { name: string }) {
  const [ref, width] = useReadout((el) => getComputedStyle(el).width);
  return (
    <div className="min-w-0 space-y-2">
      <div className="flex flex-wrap justify-between gap-1 font-mono text-meta">
        <span>{name}</span><span className="text-content-secondary">{width}</span>
      </div>
      <div className="bg-surface-muted">
        <div ref={ref} style={{ width: variable("spacing-" + name) }} className="h-1.5 bg-content-secondary" />
      </div>
    </div>
  );
}

function Layer({ name }: { name: string }) {
  const [ref, value] = useReadout((el) => getComputedStyle(el).zIndex);
  return (
    <div ref={ref} style={{ zIndex: variable("z-" + name) }} className="flex items-center justify-between gap-2 border-b border-line-subtle py-2 font-mono text-meta">
      {name} <span className="text-content-secondary">{value}</span>
    </div>
  );
}

export function Shape() {
  const [open, setOpen] = useState(false);
  const spacing = Object.keys(design.spacing);
  return (
    <div className="space-y-8">
      <div className="grid grid-cols-3 gap-4 sm:grid-cols-4 lg:grid-cols-6">
        {Object.keys(design.rounded).map((name) => <Radius key={name} name={name} />)}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <div className="w-full max-w-sm"><NestedField /></div>
        <Button variant="outline" onClick={() => setOpen(true)}>在对话框中查看</Button>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent size="sm">
            <DialogHeader>
              <DialogTitle>重命名项目</DialogTitle>
              <DialogDescription>此名称只在 SoloLab 中显示。</DialogDescription>
            </DialogHeader>
            <NestedField />
            <DialogFooter><DialogClose asChild><Button variant="outline">关闭</Button></DialogClose></DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
      <div>
        <h3 className="mb-4 font-medium">阴影与层级</h3>
        <div className="grid grid-cols-2 gap-6 bg-surface-panel p-6 sm:grid-cols-4">
          {Object.keys(extra.shadows.light).map((name) => (
            <div key={name} title={jobs["shadow-" + name]} style={{ boxShadow: variable("shadow-" + name) }}
              className="flex h-16 items-center justify-center rounded-card border border-line-subtle bg-surface-raised font-mono text-caption">
              {name}
            </div>
          ))}
        </div>
        <div className="isolate mt-3 grid grid-cols-2 gap-x-5 lg:grid-cols-5">
          {Object.keys(extra.layers).sort((a, b) => extra.layers[a] - extra.layers[b]).map((name) => <Layer key={name} name={name} />)}
        </div>
      </div>
      <div>
        <h3 className="mb-4 font-medium">间距与尺寸</h3>
        <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {spacing.filter((name) => name !== "conversation").map((name) => <Spacing key={name} name={name} />)}
        </div>
        <div className="@container mt-5"><Spacing name="conversation" /></div>
      </div>
    </div>
  );
}
