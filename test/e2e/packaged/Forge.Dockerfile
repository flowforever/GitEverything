# Real published portable AppImage runtime, no test bridge or app rebuild.
FROM fedora:44
RUN dnf -y -q install mesa-dri-drivers mesa-libEGL mesa-libGL libglvnd-egl libglvnd-glx \
    libglvnd-gles gtk3 xorg-x11-server-Xvfb dbus-daemon procps-ng \
    openbox xdotool ImageMagick tesseract tesseract-langpack-eng git python3 util-linux nodejs openssl \
    && dnf clean all

# Optional strict AX core candidate: real OS accessibility, no OCR fallback.
ARG GE_AX_DEPS=0
RUN if [ "$GE_AX_DEPS" = "1" ]; then \
      dnf -y -q install python3-gobject-base at-spi2-core /usr/bin/xwininfo /usr/bin/gdbus /usr/lib64/girepository-1.0/DBus-1.0.typelib && \
      command -v xwininfo && command -v gdbus && \
      test -r /usr/lib64/girepository-1.0/DBus-1.0.typelib && \
      python3 -c 'import gi; gi.require_version("Atspi", "2.0"); from gi.repository import Atspi' && \
      dnf clean all; else test "$GE_AX_DEPS" = "0"; fi
