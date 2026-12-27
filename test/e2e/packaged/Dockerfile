# Real published portable AppImage runtime, no test bridge or app rebuild.
FROM fedora:44
RUN dnf -y -q install mesa-dri-drivers mesa-libEGL mesa-libGL libglvnd-egl libglvnd-glx \
    libglvnd-gles gtk3 xorg-x11-server-Xvfb dbus-daemon procps-ng \
    openbox xdotool xclip ImageMagick tesseract tesseract-langpack-eng git python3 util-linux \
    && dnf clean all

# Optional read-only AT-SPI observer dependencies for the separate AX lanes.
ARG GE_AX_DEPS=0
RUN if [ "$GE_AX_DEPS" = "1" ]; then dnf -y -q install python3-gobject-base at-spi2-core xorg-x11-utils && dnf clean all; else test "$GE_AX_DEPS" = "0"; fi
