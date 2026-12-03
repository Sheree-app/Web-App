"use client";

import { Button } from "@/components/ui/button";
import { useAuth } from "@/providers/auth-provider";

export function AccountStatusModal() {
  const { accountNotice, dismissAccountNotice } = useAuth();
  if (!accountNotice) return null;

  const blocked = accountNotice === "blocked";
  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-overlay/80 p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="account-status-title" className="w-full max-w-md rounded-card bg-surface p-6 shadow-lift">
        <p className="text-eyebrow text-primary uppercase">Account notice</p>
        <h2 id="account-status-title" className="mt-2 text-section text-ink">
          {blocked ? "Your account has been blocked" : "Your account has been suspended"}
        </h2>
        <p className="mt-3 text-body text-muted">
          {blocked
            ? "You can no longer use Sheree. Please contact support if you believe this is a mistake."
            : "Your account access is temporarily unavailable. Please contact support for help."}
        </p>
        <Button className="mt-6 w-full" size="lg" onClick={dismissAccountNotice}>
          Understood
        </Button>
      </div>
    </div>
  );
}
