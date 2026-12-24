import os

# Before anything can import openvino (its conversion tools send a usage event on import unless opted
# out) or huggingface_hub; every process of the app, the worker included, imports this package first.
os.environ["OPENVINO_TELEMETRY_OPTOUT"] = "1"
os.environ["HF_HUB_DISABLE_TELEMETRY"] = "1"
