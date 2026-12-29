- Agent sessions save their header and first prompt before starting, and wait for
  each turn's result to be saved before continuing. Failed saves no longer
  silently clear a pending prompt, and ambiguous historical transcripts are
  preserved without allowing a new turn to overwrite their sequence.
