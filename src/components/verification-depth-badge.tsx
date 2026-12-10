import {
  getVerificationDepthTier,
  getVerificationLayerCount,
  type VerificationRecord,
} from "@/lib/skillbridge-store";

export function VerificationDepthBadge({ record }: { record?: VerificationRecord }) {
  if (!record) return null;

  const layerCount = getVerificationLayerCount(record);
  if (layerCount === 0) return null;

  const label = layerCount === 1 ? "1 Layer" : `${layerCount}/3 Layers`;

  return (
    <span
      className="inline-flex items-center rounded-full border border-primary/25 bg-primary/10 px-2.5 py-1 text-[10px] font-semibold text-primary"
      title={getVerificationDepthTier(record)}
    >
      {label}
    </span>
  );
}
