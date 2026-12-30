import Script from "next/script";

const GTM_ID = "GTM-P5NVRJ56";

/** Google Tag Manager. Rendered on the public pages only, so lead details in /admin are never exposed to tags. */
export function Gtm() {
  return (
    <>
      <Script id="gtm-init">
        {`window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('js', new Date());
dataLayer.push({'gtm.start': new Date().getTime(), event: 'gtm.js'});`}
      </Script>
      <Script id="gtm" src={`https://www.googletagmanager.com/gtm.js?id=${GTM_ID}`} />
    </>
  );
}
