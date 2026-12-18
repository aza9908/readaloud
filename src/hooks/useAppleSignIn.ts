import { useEffect, useState } from "react";
import { bookserOrigin } from "@/lib/appAddress";
import { isNativeApp } from "@/lib/platform";
import { APPLE_SIGN_IN, appleWebFlag } from "@/lib/parentSignIn";
import { appleWebReady } from "@/lib/webIdentity";

export function useAppleSignIn(offered = true) {
  const [available, setAvailable] = useState(APPLE_SIGN_IN);
  useEffect(() => {
    if (isNativeApp || !offered || appleWebFlag === "0" || location.origin !== bookserOrigin) return;
    let active = true;
    void appleWebReady().then(ready => { if (active) setAvailable(ready); });
    return () => { active = false; };
  }, [offered]);
  return available;
}
