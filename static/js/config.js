/**
 * SaveDock Site & Google AdSense Configuration
 * To activate real Google AdSense ads after domain approval:
 *   1. Set enabled: true
 *   2. Paste your Publisher ID (e.g. "ca-pub-1234567890123456")
 *   3. Paste each Ad Unit Slot ID from your AdSense dashboard
 *   4. Update /ads.txt in app/main.py with your publisher ID
 */
window.SAVEDOCK_CONFIG = {
  brandName: "SaveDock",
  contactEmail: "support@savedock.example",
  adsense: {
    enabled: false,
    clientId: "ca-pub-0000000000000000",
    slots: {
      topBanner: "1111111111",
      midBanner: "2222222222",
      bottomBanner: "3333333333",
    },
  },
};
