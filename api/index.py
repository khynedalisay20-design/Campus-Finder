import os
import sys

# Allow importing app.py from the parent root folder
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app import app