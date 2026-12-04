cask "telpora-desktop" do
  arch arm: "aarch64", intel: "x64"

  version "0.1.0-alpha.2"
  sha256 arm:   "REPLACE_WITH_ARM64_DMG_SHA256",
         intel: "REPLACE_WITH_X64_DMG_SHA256"

  url "https://github.com/bishwajitcadhikary/telpora/releases/download/v#{version}/Telpora_#{version}_#{arch}.dmg"
  name "Telpora"
  desc "Cross-platform tunneling workbench, local web inspector, and menu bar companion"
  homepage "https://telpora.frolax.agency"

  livecheck do
    url :url
    strategy :github_latest
  end

  auto_updates true
  depends_on macos: :monterey

  app "Telpora.app"

  postflight do
    system_command "/usr/bin/xattr",
                   args: ["-cr", "#{appdir}/Telpora.app"]
  end

  zap trash: [
    "~/Library/Application Support/agency.frolax.telpora.desktop",
    "~/Library/Caches/agency.frolax.telpora.desktop",
    "~/Library/Preferences/agency.frolax.telpora.desktop.plist",
    "~/Library/Saved Application State/agency.frolax.telpora.desktop.savedState",
  ]

  caveats <<~EOS
    Telpora Desktop is currently distributed without an Apple Developer ID signature.
    Homebrew automatically clears the macOS quarantine attribute after installation.
  EOS
end
