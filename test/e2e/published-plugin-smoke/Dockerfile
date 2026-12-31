# App runtime only, with AT-SPI. No compiler, app rebuild, WebDriver or test bridge.
FROM fedora:44
RUN dnf -y -q install mesa-dri-drivers mesa-libEGL mesa-libGL libglvnd-egl libglvnd-glx \
    libglvnd-gles gtk3 xorg-x11-server-Xvfb xorg-x11-xauth dbus-daemon procps-ng \
    openbox xdotool ImageMagick git python3 python3-gobject gobject-introspection at-spi2-core util-linux shadow-utils \
    && dnf clean all
# Confirm all GI dependencies load before the actual signed app is started.
RUN python3 -c 'import gi; gi.require_version("Atspi","2.0"); from gi.repository import Atspi; assert Atspi.Role.SWITCH and Atspi.ScrollType.ANYWHERE'

# Mirror the isolated hosted runner's numeric account, with a real passwd
# entry for D-Bus/GTK; never launch the product as root.
ARG GE_SMOKE_UID
ARG GE_SMOKE_GID
RUN test "$GE_SMOKE_UID" -gt 0 && test "$GE_SMOKE_GID" -gt 0 \
    && (getent group "$GE_SMOKE_GID" >/dev/null || groupadd --gid "$GE_SMOKE_GID" ge-smoke) \
    && ! getent passwd "$GE_SMOKE_UID" >/dev/null \
    && useradd --uid "$GE_SMOKE_UID" --gid "$GE_SMOKE_GID" --no-create-home --home-dir /tmp --shell /bin/bash --no-log-init ge-smoke
USER ge-smoke
