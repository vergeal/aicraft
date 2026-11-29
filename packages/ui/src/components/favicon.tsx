/** @jsxImportSource react */
// The document head is outside the React tree this package renders into; these tags are declared here so a document
// that wants them has one place to copy from, and the app adds them to its own head markup.
export const Favicon = () => (
  <>
    <link rel="icon" type="image/png" href="/favicon-96x96-v3.png" sizes="96x96" />
    <link rel="shortcut icon" href="/favicon-v3.ico" />
    <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon-v3.png" />
    <link rel="manifest" href="/site.webmanifest" />
    <meta name="apple-mobile-web-app-title" content="AI Craft" />
  </>
)
