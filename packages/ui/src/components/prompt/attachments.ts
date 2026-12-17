import type { PromptAttachment } from "@sololab/shared-types";

export async function readAttachment(file: File): Promise<PromptAttachment> {
  const name = file.name;
  if (file.size > 4 * 1024 * 1024) throw Error(name + " 超出 4 MB 限制");
  if (
    ["image/png", "image/jpeg", "image/webp", "image/gif"].includes(file.type)
  ) {
    const data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(",")[1]);
      reader.onerror = () => reject(Error("读取图片失败"));
      reader.readAsDataURL(file);
    });
    return {
      name,
      size: file.size,
      content: { type: "image", data, mimeType: file.type },
    };
  }
  if (file.size > 512 * 1024) throw Error(name + " 超出文本附件 512 KB 限制");
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(
      await file.arrayBuffer(),
    );
  } catch {
    throw Error(name + " 不是可读取的 UTF-8 文件");
  }
  if (text.includes("\0") || !text.trim())
    throw Error(name + " 为空或不支持该格式");
  return {
    name,
    size: file.size,
    content: { type: "text", text: "附件 " + name + "\n" + text },
  };
}
