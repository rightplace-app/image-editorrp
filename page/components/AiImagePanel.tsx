// AI image panel stripped from bundle v1. The host's aiImageService depends
// on AI resource lookup + project DB integration that doesn't yet have a
// bundle-side path. Future work — wire up via ctx.sdk.rp.invoke or new
// AI-routing host hooks.

export default function AiImagePanel() {
  return (
    <div className="comp-image-editor-ai-image p-4">
      <p className="comp-image-editor-ai-image__msg text-muted-foreground">AI panel temporarily unavailable in bundle.</p>
    </div>
  );
}
