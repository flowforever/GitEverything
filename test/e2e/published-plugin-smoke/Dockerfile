# App runtime only, with AT-SPI. No compiler, app rebuild, WebDriver or test bridge.
FROM fedora:44
RUN dnf -y -q install mesa-dri-drivers mesa-libEGL mesa-libGL libglvnd-egl libglvnd-glx \
    libglvnd-gles gtk3 xorg-x11-server-Xvfb xorg-x11-xauth dbus-daemon procps-ng \
    openbox xdotool ImageMagick git python3 python3-gobject at-spi2-core util-linux \
    && dnf clean all
