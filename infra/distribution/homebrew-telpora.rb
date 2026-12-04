class Telpora < Formula
  desc "Fast, multi-tenant Rust tunneling CLI with embedded local web inspector"
  homepage "https://telpora.frolax.agency"
  version "0.1.0-alpha.2"
  license "FSL-1.1-Apache-2.0"

  on_macos do
    if Hardware::CPU.arm?
      url "https://github.com/bishwajitcadhikary/telpora/releases/download/v#{version}/telpora-aarch64-apple-darwin.tar.gz"
      sha256 "REPLACE_WITH_ARM64_MACOS_SHA256"
    else
      url "https://github.com/bishwajitcadhikary/telpora/releases/download/v#{version}/telpora-x86_64-apple-darwin.tar.gz"
      sha256 "REPLACE_WITH_X86_64_MACOS_SHA256"
    end
  end

  on_linux do
    if Hardware::CPU.arm?
      url "https://github.com/bishwajitcadhikary/telpora/releases/download/v#{version}/telpora-aarch64-unknown-linux-musl.tar.gz"
      sha256 "REPLACE_WITH_ARM64_LINUX_SHA256"
    else
      url "https://github.com/bishwajitcadhikary/telpora/releases/download/v#{version}/telpora-x86_64-unknown-linux-musl.tar.gz"
      sha256 "REPLACE_WITH_X86_64_LINUX_SHA256"
    end
  end

  def install
    bin.install "telpora"
  end

  test do
    assert_match "telpora", shell_output("#{bin}/telpora --version")
  end
end
