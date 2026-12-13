"use client";

import { usePathname } from "next/navigation";
import Script from "next/script";
import { useEffect, useState } from "react";
import { clarityId, gaId, isPrivatePath } from "@/lib/analytics/config";
import { installPrivateNavigationGuard } from "@/lib/analytics/guard";
import { TRACK_EVENT } from "@/lib/analytics/track";

type AnalyticsWindow = Window & {
  gtag?: (...args: unknown[]) => void;
  clarity?: (...args: unknown[]) => void;
};

// Loads Google Analytics and/or Microsoft Clarity when their IDs are configured, never on a private page, and
// forwards the site's conversion events (call_click, repair_request_success) to them.
export function AnalyticsScripts() {
  const pathname = usePathname() ?? ""; // nullable only in the types, because pages/ exists
  const [load, setLoad] = useState(false);

  useEffect(() => {
    if (load || (!gaId && !clarityId) || isPrivatePath(pathname)) return;
    installPrivateNavigationGuard(window);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the scripts may only render after the guard exists
    setLoad(true);
  }, [load, pathname]);

  useEffect(() => {
    function onTrack(event: Event) {
      const detail = (event as CustomEvent<{ event: string; page_type: string }>).detail;
      const w = window as AnalyticsWindow;
      if (isPrivatePath(window.location.pathname)) return;
      w.gtag?.("event", detail.event, { page_type: detail.page_type });
      w.clarity?.("event", detail.event);
    }
    window.addEventListener(TRACK_EVENT, onTrack);
    return () => window.removeEventListener(TRACK_EVENT, onTrack);
  }, []);

  if (!load) return null;

  return (
    <>
      {gaId && (
        <>
          <Script id="ga-init" strategy="afterInteractive">
            {`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}window.gtag=gtag;gtag('js',new Date());gtag('config','${gaId}');`}
          </Script>
          <Script src={`https://www.googletagmanager.com/gtag/js?id=${gaId}`} strategy="afterInteractive" />
        </>
      )}
      {clarityId && (
        <Script id="clarity-init" strategy="afterInteractive">
          {`(function(c,l,a,r,i,t,y){c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y)})(window,document,"clarity","script","${clarityId}");`}
        </Script>
      )}
    </>
  );
}
