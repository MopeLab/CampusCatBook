import { Cat } from "lucide-react";

export function Brand() {
  return (
    <span className="brand">
      <span className="brand-icon">
        <Cat aria-hidden="true" size={20} strokeWidth={1.7} />
      </span>
      <span className="brand-text">校猫志</span>
    </span>
  );
}
