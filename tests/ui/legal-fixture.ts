/** This app's own part of the kit's legal-notice test. */
export const LEGAL = {
  scanned: ["src/app/+html.tsx"],
  // The web build's own address: the site itself.
  disclosedAs: { "topraksv.github.io": "GitHub Pages" },
  transfers: [],
  retention: [],
  // Health data rests on explicit consent (KVKK m. 6), everything else on m. 5.
  basis: /Hukuki sebep: KVKK m\. [56]/,
  collected: [
    ["NSPrivacyCollectedDataTypeName", /görünen adınız/],
    ["NSPrivacyCollectedDataTypeOtherUserContent", /Ayar verisi/],
    ["NSPrivacyCollectedDataTypePhotosorVideos", /Görsel veri/],
    ["NSPrivacyCollectedDataTypeHealth", /Sağlık verisi/],
  ] as const,
};
