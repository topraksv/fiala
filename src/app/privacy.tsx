/** The KVKK notice on a route that opens before an account exists. Only the route: the
 *  text is `LegalNoticeBody`, shared with sign-up's sheet so the two cannot drift. */

import { useSession } from "../kit/auth/session";
import { tr } from "../i18n/tr";
import { Screen } from "../ui/components";
import { LegalNoticeBody } from "../kit/ui/legal-notice";

export default function PrivacyScreen() {
  const signedIn = useSession((s) => s.userId != null);
  return (
    <Screen title={tr.legal.title} back={signedIn ? "/settings" : "/sign-in"} width="form">
      <LegalNoticeBody />
    </Screen>
  );
}
