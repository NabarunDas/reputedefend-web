import { SocialPlatformIcon } from "@/components/social-icons"
import {
  socialLinkLabel,
  socialPendingLabel,
  visibleSocialProfiles,
} from "@/lib/social-profiles"

export function FooterSocial({ deploymentEnvironment }: { deploymentEnvironment?: string }) {
  const profiles = visibleSocialProfiles(deploymentEnvironment)

  return (
    <nav className="footer-social" aria-labelledby="footer-social-heading">
      <p id="footer-social-heading" className="footer-social-heading">
        Follow Telloya
      </p>
      <ul className="footer-social-list">
        {profiles.map((profile) => (
          <li key={profile.id}>
            {profile.status === "verified" ? (
              <a
                className="footer-social-link"
                href={profile.href}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={socialLinkLabel(profile.name)}
              >
                <SocialPlatformIcon id={profile.id} />
              </a>
            ) : (
              <span
                className="footer-social-pending"
                role="img"
                aria-label={socialPendingLabel(profile.name)}
              >
                <SocialPlatformIcon id={profile.id} />
                <span className="footer-social-pending-caption" aria-hidden="true">
                  Pending
                </span>
              </span>
            )}
          </li>
        ))}
      </ul>
    </nav>
  )
}
