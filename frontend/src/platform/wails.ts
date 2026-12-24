// Wails v3 桥接：调用 Go 服务绑定，并做生成模型 ↔ 应用层对象的转换。

import type { Annotation, ImportResult, OpenedDocument, TextAnchor } from "@/types";
import { docModeOf } from "@/formats";
import type { Platform } from "./index";
import { Events } from "@wailsio/runtime";
import { App } from "../../bindings/annoti";

/** 拖拽接受的扩展名（与 Go 对话框过滤器一致；路径过滤在前端做） */
const DROPPABLE_EXTS = new Set([
  ".md", ".markdown", ".txt", ".text",
  ".html", ".htm", ".json", ".xml", ".csv", ".tsv", ".epub",
  ".yaml", ".yml", ".toml", ".ini", ".cfg", ".conf", ".config", ".properties", ".env",
  ".rst", ".adoc", ".asciidoc", ".org", ".tex", ".latex",
  ".diff", ".patch", ".log", ".jsonl", ".ndjson",
]);

/** 生成的模型类型（从绑定签名推导，避免硬编码生成文件内部路径） */
type WireDocument = NonNullable<Awaited<ReturnType<typeof App.OpenDocument>>>;
type WireAnnotation = Awaited<ReturnType<typeof App.SaveAnnotation>>;

/** 生成的文档模型 → 应用层对象 */
function toOpenedDocument(d: WireDocument): OpenedDocument {
  return {
    id: String(d.id ?? ""),
    path: String(d.path ?? ""),
    name: String(d.name ?? ""),
    checksum: String(d.checksum ?? ""),
    size: Number(d.size ?? 0),
    changed: Boolean(d.changed),
    createdAt: Number(d.createdAt ?? 0),
    updatedAt: Number(d.updatedAt ?? 0),
    content: String(d.content ?? ""),
    mode: docModeOf(String(d.path ?? "")),
    libraryPath: d.libraryPath ? String(d.libraryPath) : undefined,
  };
}

export const wailsPlatform: Platform = {
  async openDocument(): Promise<OpenedDocument | null> {
    const doc = await App.OpenDocument();
    return doc ? toOpenedDocument(doc) : null;
  },

  async openDocumentPath(path: string): Promise<OpenedDocument | null> {
    const doc = await App.OpenDocumentPath(path);
    return doc ? toOpenedDocument(doc) : null;
  },

  async loadAnnotations(docId) {
    const list = await App.LoadAnnotations(docId);
    return (list ?? []).map(normalizeAnnotation);
  },

  async saveAnnotation(anno) {
    return normalizeAnnotation(await App.SaveAnnotation(toModel(anno)));
  },

  async deleteAnnotation(id) {
    await App.DeleteAnnotation(id);
  },

  async exportAnnotations(docId) {
    return App.ExportAnnotations(docId);
  },

  async importAnnotations(docId) {
    const result = await App.ImportAnnotations(docId);
    if (!result) return null;
    return {
      imported: result.imported,
      updated: result.updated,
      skipped: result.skipped,
      checksumSame: result.checksumSame,
    } satisfies ImportResult;
  },

  async getUI() {
    return App.GetUI();
  },

  async setUI(json) {
    await App.SetUI(json);
  },

  async openDataDir() {
    await App.OpenDataDir();
  },

  async openExternal(url) {
    await App.OpenExternal(url);
  },

  onDroppedDocument(cb) {
    // 拖拽由 Go 侧 WindowFilesDropped 事件接收，经 files-dropped 自定义事件
    // 转发原始路径；扩展名过滤与打开流程留在前端，保持单一来源。
    return Events.On("files-dropped", (event) => {
      const paths = Array.isArray(event.data) ? (event.data as string[]) : [];
      const path = paths.find((p) => DROPPABLE_EXTS.has(p.slice(p.lastIndexOf(".")).toLowerCase()));
      if (!path) return;
      void App.OpenDocumentPath(path)
        .then((doc) => {
          if (doc) cb(toOpenedDocument(doc));
        })
        .catch((err) => console.error("拖拽打开失败:", err));
    });
  },
};

/** 生成的模型 → 应用层普通对象 */
function normalizeAnnotation(m: WireAnnotation | null | undefined): Annotation {
  const a = (m ?? {}) as unknown as Record<string, unknown>;
  const anchor = (a.anchor ?? {}) as Partial<TextAnchor>;
  const region = anchor.region as TextAnchor["region"] | undefined;
  return {
    id: String(a.id ?? ""),
    documentId: String(a.documentId ?? ""),
    parentId: a.parentId ? String(a.parentId) : undefined,
    authorId: String(a.authorId ?? ""),
    authorName: String(a.authorName ?? ""),
    quote: String(a.quote ?? ""),
    body: String(a.body ?? ""),
    anchor: {
      type: anchor.type === "region" ? "region" : "text",
      start: Number(anchor.start ?? 0),
      end: Number(anchor.end ?? 0),
      exact: String(anchor.exact ?? ""),
      prefix: String(anchor.prefix ?? ""),
      suffix: String(anchor.suffix ?? ""),
      region: region
        ? {
            x: Number(region.x ?? 0),
            y: Number(region.y ?? 0),
            w: Number(region.w ?? 0),
            h: Number(region.h ?? 0),
            img: region.img ? String(region.img) : undefined,
            page: Boolean((region as { page?: boolean }).page),
          }
        : undefined,
    },
    color: a.color ? String(a.color) : undefined,
    resolved: Boolean(a.resolved),
    createdAt: Number(a.createdAt ?? 0),
    updatedAt: Number(a.updatedAt ?? 0),
  };
}

/** 应用层对象 → 生成的接口模型 */
function toModel(a: Annotation): WireAnnotation {
  return {
    id: a.id,
    documentId: a.documentId,
    parentId: a.parentId ?? "",
    authorId: a.authorId,
    authorName: a.authorName,
    quote: a.quote,
    body: a.body,
    anchor: {
      type: a.anchor.type,
      start: a.anchor.start,
      end: a.anchor.end,
      exact: a.anchor.exact,
      prefix: a.anchor.prefix,
      suffix: a.anchor.suffix,
      region: a.anchor.region
        ? {
            x: a.anchor.region.x,
            y: a.anchor.region.y,
            w: a.anchor.region.w,
            h: a.anchor.region.h,
            img: a.anchor.region.img,
            page: a.anchor.region.page,
          }
        : null,
    },
    color: a.color ?? "",
    resolved: a.resolved,
    createdAt: a.createdAt,
    updatedAt: a.updatedAt,
  };
}
