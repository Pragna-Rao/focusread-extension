import sys
import base64
import re

def minify(code):
    # Remove single-line comments
    code = re.sub(r'//.*', '', code)
    # Remove multi-line comments
    code = re.sub(r'/\*.*?\*/', '', code, flags=re.DOTALL)
    # Remove excessive whitespace but keep enough so it doesn't break syntax
    code = '\n'.join([line.strip() for line in code.split('\n') if line.strip()])
    return code

def obfuscate(file_path):
    with open(file_path, 'r', encoding='utf-8') as f:
        code = f.read()
    
    minified_code = minify(code)
    
    # Base64 encode the minified code
    b64_code = base64.b64encode(minified_code.encode('utf-8')).decode('utf-8')
    
    # Create the obfuscated payload
    obfuscated = f"eval(atob('{b64_code}'));"
    
    with open(file_path, 'w', encoding='utf-8') as f:
        f.write(obfuscated)

if __name__ == '__main__':
    for file_path in sys.argv[1:]:
        print(f"Obfuscating {file_path}...")
        obfuscate(file_path)
