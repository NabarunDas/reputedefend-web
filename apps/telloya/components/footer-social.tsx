import { SocialPlatformIcon } from "@/components/social-icons"
import {
  socialLinkLabel,
  verifiedSocialProfiles,
} from "@/lib/social-profiles"

export function FooterSocial({ deploymentEnvironment }: { deploymentEnvironment?: string }) {
  void deploymentEnvironment
  const profiles = verifiedSocialProfiles()

  return (
    <nav className="footer-social" aria-labelledby="footer-social-heading">
      <p id="footer-social-heading" className="footer-social-heading">
        Follow Telloya
      </p>
      <ul className="footer-social-list">
        {profiles.map((profile) => (
          <li key={profile.id}>
            <a
              className="footer-social-control"
              href={profile.href}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={socialLinkLabel(profile.name)}
            >
              <SocialPlatformIcon id={profile.id} />
            </a>
          </li>
        ))}
      </ul>
    </nav>
  )
}
