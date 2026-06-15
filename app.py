from flask import Flask, render_template, jsonify, request
import requests
import xml.etree.ElementTree as ET
import datetime

app = Flask(__name__)

# Cache store
_cache = {
    'data': None,
    'last_fetched': None
}
CACHE_DURATION = datetime.timedelta(minutes=15)

def parse_feed_xml(xml_content):
    try:
        # Atom namespaces
        root = ET.fromstring(xml_content)
        ns = {'atom': 'http://www.w3.org/2005/Atom'}
        
        entries = []
        for entry in root.findall('atom:entry', ns):
            title_elem = entry.find('atom:title', ns)
            title = title_elem.text.strip() if title_elem is not None and title_elem.text else ""
            
            updated_elem = entry.find('atom:updated', ns)
            updated = updated_elem.text.strip() if updated_elem is not None and updated_elem.text else ""
            
            id_elem = entry.find('atom:id', ns)
            entry_id = id_elem.text.strip() if id_elem is not None and id_elem.text else ""
            
            link_elem = entry.find('atom:link[@rel="alternate"]', ns)
            link = link_elem.get('href', '').strip() if link_elem is not None else ""
            
            content_elem = entry.find('atom:content', ns)
            content = content_elem.text.strip() if content_elem is not None and content_elem.text else ""
            
            entries.append({
                'id': entry_id,
                'title': title, # Typically the date
                'updated': updated,
                'link': link,
                'content': content
            })
        return entries
    except Exception as e:
        print(f"Error parsing Atom XML feed: {e}")
        return []

def get_release_notes(force=False):
    global _cache
    now = datetime.datetime.now()
    
    if not force and _cache['data'] is not None and _cache['last_fetched'] is not None:
        if now - _cache['last_fetched'] < CACHE_DURATION:
            return _cache['data'], _cache['last_fetched']
            
    url = "https://docs.cloud.google.com/feeds/bigquery-release-notes.xml"
    try:
        response = requests.get(url, timeout=10)
        response.raise_for_status()
        entries = parse_feed_xml(response.content)
        
        if entries:
            _cache['data'] = entries
            _cache['last_fetched'] = now
            return entries, now
        elif _cache['data'] is not None:
            # Fallback to expired cache if new request yields no entries
            return _cache['data'], _cache['last_fetched']
        else:
            return [], None
    except Exception as e:
        print(f"Error fetching BigQuery release notes: {e}")
        if _cache['data'] is not None:
            return _cache['data'], _cache['last_fetched']
        return [], None

@app.route('/')
def index():
    return render_template('index.html')

@app.route('/api/notes')
def api_notes():
    force = request.args.get('refresh', 'false').lower() == 'true'
    notes, last_fetched = get_release_notes(force=force)
    
    if not notes:
        return jsonify({
            'status': 'error',
            'message': 'Failed to fetch release notes from Google Cloud feed.'
        }), 500
        
    return jsonify({
        'status': 'success',
        'last_fetched': last_fetched.isoformat() if last_fetched else None,
        'notes': notes
    })

if __name__ == '__main__':
    app.run(debug=True, host='127.0.0.1', port=5000)
