from pathlib import Path
import hashlib
from pydantic import BaseModel

class Document(BaseModel):
    id: str
    tenant: str
    title: str
    source_path: str
    body: str
    hash: str

class Chunk(BaseModel):
    content: str
    section: str
    chunk_index: int
    hash: str

def parse_document(content: str, source_path: str) -> Document:
    doc_id: str = ""
    title: str = ""
    tenant: str = ""
    
    try:
        prefix, frontmatter, raw_body = content.split("---", 2)
    except ValueError:
        raise ValueError(f"Invalid format in {source_path}") from None
    
    if prefix.strip():
        raise ValueError(f"Frontmatter must be at the top of the file in {source_path} ")
    
    frontmatter = frontmatter.strip().splitlines()
    
    for line in frontmatter:
        
        if line.strip().startswith('id:'):
            doc_id = line.split(":", 1)[1].strip()
            
        elif line.strip().startswith('title:'):
            title = line.split(":", 1)[1].strip()
        
        elif line.strip().startswith('tenant_id:'):
            tenant = line.split(":", 1)[1].strip()
    
    if doc_id == "":
        raise ValueError(f"Id is needed in frontmatter {source_path}", )
        
    if title == "":
        raise ValueError(f"title is needed in frontmatter, {source_path}")
    
    if tenant.strip() == '':
        tenant = 'default'        
        
    doc_hash = hashlib.sha256(content.encode("utf-8")).hexdigest()
    return Document(
        id=doc_id,
        tenant=tenant,
        title=title,
        source_path=source_path,
        body=raw_body.strip(),
        hash=doc_hash,
    )
            

def chunk_document(body: str, page_title: str) -> list[Chunk]:
    content = body.strip().splitlines()
    chunk = ''
    chunks: list[Chunk] = []
    section_title = ''
    
    for lines in content:
        
        lines = lines.strip()
        
        if lines == '':
            continue
        
        if lines.startswith('## '):
            if chunk:
                chunks.append(
                    Chunk(
                        content=chunk, 
                        section=section_title, 
                        chunk_index=len(chunks),
                        hash = hashlib.sha256(chunk.encode("utf-8")).hexdigest()
                        ))
            section_title = lines.split('## ')[1]
            chunk = f"{page_title} > {section_title}\n\n"
        
        else:
            chunk = f"{chunk} {lines}"
            
    if chunk:
        chunks.append(Chunk(
            content=chunk, 
            section=section_title, 
            chunk_index=len(chunks), 
            hash = hashlib.sha256(chunk.encode("utf-8")).hexdigest()))
    
    return chunks

def load_documents(folder: Path) -> list[Document]:
    files = []
    documents: list[Document] = []
    
    for file in folder.glob("*.md"):
        if file.is_file():
            files.append(file.name)
    
    if len(files) == 0:
        raise ValueError(f"There are no files in the {folder} folder")
    
    for file in files:
        with open(folder/file, "r", encoding="utf-8") as f:
            content = f.read()
            
        parsed_doc = parse_document(content, str(file))
        documents.append(parsed_doc)
    
    ids = [doc.id for doc in documents]

    if len(ids) != len(set(ids)):
        raise ValueError("files can't share the same id")
    
    return documents


# if __name__ == "__main__":
    
#     path = Path(__file__).resolve().parent.parent / "knowledge_base"
#     load_documents(path)
    
        