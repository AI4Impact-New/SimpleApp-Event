"""Demo-only pricing, authenticated payment links and immutable purchase snapshots.

No endpoint accepts payment credentials, settles money, or grants enrolment.
"""
import io
import os
import uuid
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from datetime import datetime, timezone
from pathlib import Path

from shared.db import execute_query, get_db_cursor
from learning.service import admin
from learning.validation import ApiError, identifier, integer


def discount_basis_points(value):
    if isinstance(value,bool) or not isinstance(value,(int,float,str,Decimal)):
        raise ApiError(400,'discount_percentage must be between 0 and 100 with at most two decimals')
    try:
        amount=Decimal(str(value))
        if not amount.is_finite() or not 0 <= amount <= 100 or amount*100 != (amount*100).to_integral_value():
            raise ValueError()
        return int(amount*100)
    except (InvalidOperation,ValueError):
        raise ApiError(400,'discount_percentage must be between 0 and 100 with at most two decimals')


GST_TAX_BPS = 1800
_DEFAULT_GST_EFFECTIVE_AT = datetime(2026, 12, 7, 13, 0, tzinfo=timezone.utc)


def gst_effective_at():
    raw=(os.environ.get('GST_EFFECTIVE_AT') or '').strip()
    if not raw: return _DEFAULT_GST_EFFECTIVE_AT
    parsed=datetime.fromisoformat(raw.replace('Z','+00:00'))
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)


def _as_utc_datetime(val):
    if isinstance(val,datetime):
        return val if val.tzinfo else val.replace(tzinfo=timezone.utc)
    if isinstance(val,str) and val.strip():
        try:
            parsed=datetime.fromisoformat(val.strip().replace('Z','+00:00'))
            return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)
        except ValueError:
            return None
    return None


def unbundle_gst(total_paise, tax_bps=GST_TAX_BPS):
    total=int(total_paise)
    if total<=0 or tax_bps<=0:
        return total,0
    approx=int((Decimal(total)*10000/(10000+tax_bps)).quantize(Decimal('1'),rounding=ROUND_HALF_UP))
    for cand in range(max(0,approx-2),approx+3):
        tax=int((Decimal(cand)*tax_bps/10000).quantize(Decimal('1'),rounding=ROUND_HALF_UP))
        if cand+tax==total:
            return cand,tax
    return None,0


def order_gst_breakdown(row, default_demo=False):
    """Reconstruct base price, subtotal, and GST from existing DB columns without schema changes."""
    marked_stored=int(row.get('marked_price_paise') or 0)
    discount_bps=int(row.get('discount_bps') or 0)
    discount_paise=int(row.get('discount_paise') or 0)
    total_paise=int(row.get('total_paise') or 0)

    if row.get('tax_paise') is not None or row.get('tax_bps') is not None:
        tax_bps=int(row.get('tax_bps') or 0)
        tax_paise=int(row.get('tax_paise') or 0)
        subtotal_paise=int(row['subtotal_paise']) if row.get('subtotal_paise') is not None else total_paise-tax_paise
        base_marked=subtotal_paise+discount_paise if tax_paise>0 and marked_stored==total_paise+discount_paise else marked_stored
        return {'marked_price_paise':base_marked,'subtotal_paise':subtotal_paise,
                'tax_bps':tax_bps,'tax_percentage':tax_bps/100,'tax_paise':tax_paise}

    created_utc=_as_utc_datetime(row.get('created_at'))
    is_eligible=(
        not bool(row.get('demo',default_demo))
        and row.get('fee_installment_id') is None
        and created_utc is not None
        and created_utc>=gst_effective_at()
    )
    if is_eligible:
        subtotal,tax=unbundle_gst(total_paise,GST_TAX_BPS)
        if subtotal is not None:
            base_marked=subtotal+discount_paise
            expected_discount=int((Decimal(base_marked)*discount_bps/10000).quantize(Decimal('1'),rounding=ROUND_HALF_UP))
            if discount_bps==0 or expected_discount==discount_paise:
                return {'marked_price_paise':base_marked,'subtotal_paise':subtotal,
                        'tax_bps':GST_TAX_BPS,'tax_percentage':GST_TAX_BPS/100,'tax_paise':tax}

    return {'marked_price_paise':marked_stored,'subtotal_paise':marked_stored-discount_paise,
            'tax_bps':0,'tax_percentage':0.0,'tax_paise':0}


def amounts(marked, bps, tax_bps=0):
    marked=integer(marked,0,1000000000,'marked_price_paise')
    bps=integer(bps,0,10000,'discount_bps')
    tax_bps=integer(tax_bps,0,10000,'tax_bps')
    discount=int((Decimal(marked)*bps/10000).quantize(Decimal('1'),rounding=ROUND_HALF_UP))
    subtotal=marked-discount
    tax=int((Decimal(subtotal)*tax_bps/10000).quantize(Decimal('1'),rounding=ROUND_HALF_UP))
    return {'marked_price_paise':marked,'discount_bps':bps,'discount_percentage':bps/100,
            'discount_paise':discount,'subtotal_paise':subtotal,'tax_bps':tax_bps,
            'tax_percentage':tax_bps/100,'tax_paise':tax,'total_paise':subtotal+tax,'currency':'INR'}


def catalog(actor):
    rows=execute_query('SELECT id,title,slug,marked_price_paise,discount_bps FROM courses WHERE archived=false AND status=\'published\' ORDER BY display_order,id',fetch='all') or []
    return [{**r,**amounts(int(r['marked_price_paise']),r['discount_bps'],GST_TAX_BPS)} for r in rows]


def admin_catalog(actor):
    """Admin pricing list: drafts included so a course can be priced before it goes live."""
    admin(actor)
    rows=execute_query('SELECT id,title,slug,status,marked_price_paise,discount_bps FROM courses WHERE archived=false ORDER BY display_order,id',fetch='all') or []
    return [{**r,**amounts(int(r['marked_price_paise']),r['discount_bps'])} for r in rows]


def set_price(actor,cid,body):
    admin(actor);cid=identifier(cid)
    if set(body)-{'marked_price_paise','discount_percentage'}: raise ApiError(400,'Unknown pricing field')
    marked=integer(body.get('marked_price_paise'),0,1000000000,'marked_price_paise')
    bps=discount_basis_points(body.get('discount_percentage',0))
    row=execute_query('UPDATE courses SET marked_price_paise=%s,discount_bps=%s,updated_at=now() WHERE id=%s AND archived=false RETURNING id,title',
                      (marked,bps,cid),fetch='one')
    if not row: raise ApiError(404,'Active course not found')
    return {**row,**amounts(marked,bps)}


def order_response(row):
    return {**row,'demo':True,'checkout_url':os.environ.get('CHECKOUT_PAGE_URL','https://main.d16744ddqs159z.amplifyapp.com/checkout')+'?order='+str(row['id']),
            'invoice_url':'/billing/orders/'+str(row['id'])+'/invoice','payment_provider':'Paintly (demo)',
            'notice':'Demo only. No money is collected and no course access is granted.'}


def create_order(actor,body,as_admin=False):
    from learning import payments
    if payments.enabled(): return payments.create(actor,body,as_admin)
    if body.get('product_type') == 'programme_plus':
        raise ApiError(503, 'Online checkout for Programme+ is not available yet')
    if as_admin: admin(actor)
    if set(body)-({'course_id','request_id','buyer_email'} if as_admin else {'course_id','request_id'}): raise ApiError(400,'Unknown order field')
    cid=identifier(body.get('course_id'));request=identifier(body.get('request_id'))
    with get_db_cursor() as cur:
        if as_admin:
            email=body.get('buyer_email')
            if not isinstance(email,str) or not email.strip() or len(email)>254: raise ApiError(400,'buyer_email is required')
            cur.execute('SELECT id,name,email FROM users WHERE lower(email)=%s',(email.strip().lower(),))
        else: cur.execute('SELECT id,name,email FROM users WHERE id=%s',(actor['id'],))
        buyer=cur.fetchone()
        if not buyer: raise ApiError(404,'Student account not found; ask the student to sign up first')
        uid=str(buyer['id'])
        cur.execute('SELECT pg_advisory_xact_lock(hashtextextended(%s,0))',('order:'+uid+request,))
        cur.execute('SELECT * FROM demo_orders WHERE user_id=%s AND request_id=%s',(uid,request))
        existing=cur.fetchone()
        if existing:
            if str(existing['course_id'])!=cid: raise ApiError(409,'Request ID was already used for another course')
            return order_response(existing)
        cur.execute("SELECT * FROM courses WHERE id=%s AND archived=false AND status='published' FOR SHARE",(cid,))
        course=cur.fetchone()
        if not course: raise ApiError(404,'Published course not found')
        price=amounts(int(course['marked_price_paise']),course['discount_bps'])
        cur.execute('''INSERT INTO demo_orders(id,request_id,user_id,course_id,course_title,buyer_name,buyer_email,
            marked_price_paise,discount_bps,discount_paise,total_paise,created_by)
            VALUES(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING *''',
            (str(uuid.uuid4()),request,uid,cid,course['title'],buyer['name'] or 'Learner',buyer['email'],
             price['marked_price_paise'],price['discount_bps'],price['discount_paise'],price['total_paise'],actor['id']))
        return order_response(cur.fetchone())


def listing(actor,as_admin=False):
    if as_admin: admin(actor)
    rows=execute_query('SELECT * FROM demo_orders '+('' if as_admin else 'WHERE user_id=%s ')+ 'ORDER BY created_at DESC LIMIT 200',
                       () if as_admin else (actor['id'],),fetch='all') or []
    from learning import payments
    paid=execute_query('SELECT * FROM payment_orders '+('' if as_admin else 'WHERE user_id=%s ')+ 'ORDER BY created_at DESC LIMIT 200',
        () if as_admin else (actor['id'],),fetch='all') or []
    return sorted([order_response(r) for r in rows]+[payments.response(r) for r in paid],key=lambda r:r['created_at'],reverse=True)[:200]


def get_order(actor,oid):
    row=execute_query('SELECT * FROM demo_orders WHERE id=%s',(identifier(oid),),fetch='one')
    if not row:
        from learning import payments
        return payments.get(actor,oid)
    if not actor['admin'] and str(row['user_id'])!=actor['id']: raise ApiError(404,'Order not found')
    return order_response(row)


def finish(actor,oid,body):
    if set(body)!={'action'} or body['action'] not in ('complete_demo','cancel'): raise ApiError(400,'action must be complete_demo or cancel')
    with get_db_cursor() as cur:
        cur.execute('SELECT *,now() AS server_now FROM demo_orders WHERE id=%s FOR UPDATE',(identifier(oid),))
        row=cur.fetchone()
        if not row or str(row['user_id'])!=actor['id']: raise ApiError(404,'Order not found')
        target='demo_completed' if body['action']=='complete_demo' else 'cancelled'
        if row['status']==target: return order_response(row)
        if row['status']!='pending': raise ApiError(409,'Order is already finalised')
        if row['expires_at']<=row['server_now']: raise ApiError(410,'This demo payment link expired; create a new order')
        cur.execute("UPDATE demo_orders SET status=%s,completed_at=CASE WHEN %s='demo_completed' THEN now() ELSE NULL END WHERE id=%s RETURNING *",(target,target,row['id']))
        return order_response(cur.fetchone())


def invoice_pdf(actor,oid):
    row=get_order(actor,oid)
    from reportlab.pdfgen import canvas
    from reportlab.lib.pagesizes import A4
    from reportlab.lib import colors
    from reportlab.lib.utils import simpleSplit
    out=io.BytesIO()
    pdf=canvas.Canvas(out,pagesize=A4)
    w,h=A4
    is_demo=bool(row.get('demo',True))
    status=str(row.get('status') or 'pending').lower()
    pdf.setTitle(('AI4Impact Demo Invoice ' if is_demo else 'AI4Impact Order ')+str(row['id']))
    pdf.setAuthor('AI4Impact')

    navy=colors.HexColor('#081328')
    teal=colors.HexColor('#018a74')
    slate_900=colors.HexColor('#0f172a')
    slate_600=colors.HexColor('#475569')
    slate_500=colors.HexColor('#64748b')
    slate_400=colors.HexColor('#94a3b8')
    border_col=colors.HexColor('#e2e8f0')
    card_bg=colors.HexColor('#fafcfe')
    tbl_hdr_bg=colors.HexColor('#f2f6fb')
    total_bg=colors.HexColor('#ebf6f4')

    def money(paise):
        return 'INR '+format(Decimal(int(paise or 0))/100,',.2f')

    def fmt_pct(bps):
        pct=(Decimal(int(bps or 0))/100).normalize()
        txt=format(pct,'f')
        return txt.rstrip('0').rstrip('.') if '.' in txt else txt

    created_at=row.get('created_at')
    created_str=created_at.strftime('%d %B %Y') if hasattr(created_at,'strftime') else str(created_at or '')
    gst=order_gst_breakdown(row,default_demo=True)
    marked_paise=gst['marked_price_paise']
    discount_bps=int(row.get('discount_bps') or 0)
    discount_paise=int(row.get('discount_paise') or 0)
    subtotal_paise=gst['subtotal_paise']
    tax_bps=gst['tax_bps']
    tax_paise=gst['tax_paise']
    total_paise=int(row.get('total_paise') or (subtotal_paise+tax_paise))
    refunded_paise=int(row.get('refunded_paise') or 0)

    # Modern Dark Header
    hdr_h=108
    pdf.setFillColor(navy)
    pdf.rect(0,h-hdr_h,w,hdr_h,stroke=0,fill=1)
    pdf.setFillColor(teal)
    pdf.rect(0,h-hdr_h-4,w,4,stroke=0,fill=1)

    logo_path=Path(__file__).parent/'assets'/'logo.png'
    pdf.drawImage(str(logo_path),40,h-76,44,44,mask='auto')
    pdf.setFillColor(colors.white)
    pdf.setFont('Helvetica-Bold',20)
    pdf.drawString(96,h-50,'AI4Impact')
    pdf.setFillColor(slate_400)
    pdf.setFont('Helvetica',8.5)
    pdf.drawString(96,h-65,'Samagyaan Data Solutions Pvt. Ltd. · learn.ai4impact.in')
    pdf.drawString(96,h-77,'CIN: U74999TG2018PTC125732')

    doc_title='DEMO / PRO FORMA INVOICE' if is_demo else ('PAYMENT RECEIPT' if status in ('paid','partially_refunded','refunded') else 'ORDER SUMMARY')
    pdf.setFillColor(colors.white)
    pdf.setFont('Helvetica-Bold',14)
    pdf.drawRightString(w-40,h-48,doc_title)

    if is_demo:
        pill_label,pill_bg,pill_fg='DEMO','#fef3c7','#92400e'
    elif status=='paid':
        pill_label,pill_bg,pill_fg='PAID','#d1fae5','#065f46'
    elif status=='partially_refunded':
        pill_label,pill_bg,pill_fg='PARTIALLY REFUNDED','#e0e7ff','#3730a3'
    elif status=='refunded':
        pill_label,pill_bg,pill_fg='REFUNDED','#e0e7ff','#3730a3'
    elif status in ('cancelled','failed','expired'):
        pill_label,pill_bg,pill_fg=status.upper(),'#fee2e2','#991b1b'
    else:
        pill_label,pill_bg,pill_fg=status.replace('_',' ').upper(),'#fef3c7','#92400e'

    pill_w=pdf.stringWidth(pill_label,'Helvetica-Bold',8)+20
    pill_h=18
    pill_x=w-40-pill_w
    pill_y=h-76
    pdf.setFillColor(colors.HexColor(pill_bg))
    pdf.roundRect(pill_x,pill_y,pill_w,pill_h,9,stroke=0,fill=1)
    pdf.setFillColor(colors.HexColor(pill_fg))
    pdf.setFont('Helvetica-Bold',8)
    pdf.drawCentredString(pill_x+pill_w/2,pill_y+6,pill_label)

    # 2-Column Metadata Card (Billed To + Issued By | Receipt Details)
    card_top=h-132
    left_x=56
    right_label_x=312
    right_val_x=w-56
    name_lines=simpleSplit(str(row.get('buyer_name') or 'Learner'),'Helvetica-Bold',11,236) or ['Learner']
    email_lines=simpleSplit(str(row.get('buyer_email') or ''),'Helvetica',9.5,236)
    company_name='Samagyaan Data Solutions Pvt. Ltd.'
    company_cin='CIN: U74999TG2018PTC125732'
    company_addr='PLOT NO 2, SURVEY NO. 101/A, PEERANCHERUVU, HYDERABAD'
    company_gst='GST No.: 36ABACS5983Q1ZG'
    addr_lines=simpleSplit(company_addr,'Helvetica',8.5,236) or [company_addr]
    left_h=18+len(name_lines)*15+len(email_lines)*13+14+14+13+12+len(addr_lines)*12+16

    gateway='Demo Checkout' if is_demo else str(row.get('payment_provider') or 'Online')
    detail_rows=[('Date',created_str),('Order Ref',str(row['id'])),('Gateway',gateway)]
    if not is_demo:
        detail_rows.append(('Payment ID',str(row.get('provider_payment_id') or 'Pending')))
    wrapped_details=[]
    right_h=18
    for lbl,val in detail_rows:
        fnt='Helvetica-Bold' if lbl=='Order Ref' else 'Helvetica'
        vlines=simpleSplit(val,fnt,8.5,175) or ['']
        wrapped_details.append((lbl,vlines))
        right_h+=len(vlines)*13+2

    card_h=max(left_h,right_h)+20
    card_bottom=card_top-card_h
    pdf.setFillColor(card_bg)
    pdf.setStrokeColor(border_col)
    pdf.setLineWidth(0.75)
    pdf.roundRect(40,card_bottom,w-80,card_h,6,stroke=1,fill=1)

    ly=card_top-20
    pdf.setFillColor(slate_500)
    pdf.setFont('Helvetica-Bold',8)
    pdf.drawString(left_x,ly,'BILLED TO')
    ly-=17
    pdf.setFillColor(slate_900)
    pdf.setFont('Helvetica-Bold',11)
    for line in name_lines:
        pdf.drawString(left_x,ly,line)
        ly-=15
    pdf.setFillColor(slate_600)
    pdf.setFont('Helvetica',9.5)
    for line in email_lines:
        pdf.drawString(left_x,ly,line)
        ly-=13

    ly-=10
    pdf.setFillColor(slate_500)
    pdf.setFont('Helvetica-Bold',8)
    pdf.drawString(left_x,ly,'ISSUED BY')
    ly-=14
    pdf.setFillColor(slate_900)
    pdf.setFont('Helvetica-Bold',9.5)
    pdf.drawString(left_x,ly,company_name)
    ly-=13
    pdf.setFillColor(slate_600)
    pdf.setFont('Helvetica',8.5)
    pdf.drawString(left_x,ly,company_cin)
    ly-=12
    for line in addr_lines:
        pdf.drawString(left_x,ly,line)
        ly-=12
    pdf.drawString(left_x,ly,company_gst)
    ly-=12

    ry=card_top-20
    pdf.setFillColor(slate_500)
    pdf.setFont('Helvetica-Bold',8)
    pdf.drawString(right_label_x,ry,'RECEIPT DETAILS')
    ry-=17
    for lbl,vlines in wrapped_details:
        pdf.setFillColor(slate_500)
        pdf.setFont('Helvetica',8.5)
        pdf.drawString(right_label_x,ry,lbl)
        pdf.setFillColor(slate_900)
        pdf.setFont('Helvetica-Bold' if lbl=='Order Ref' else 'Helvetica',8.5)
        for vline in vlines:
            pdf.drawRightString(right_val_x,ry,vline)
            ry-=13
        ry-=2

    # Line-Item Breakdown Table
    tbl_top=card_bottom-20
    hdr_bar_h=24
    pdf.setFillColor(tbl_hdr_bg)
    pdf.setStrokeColor(border_col)
    pdf.rect(40,tbl_top-hdr_bar_h,w-80,hdr_bar_h,stroke=1,fill=1)
    pdf.setFillColor(slate_600)
    pdf.setFont('Helvetica-Bold',8)
    pdf.drawString(54,tbl_top-15,'DESCRIPTION')
    pdf.drawRightString(w-54,tbl_top-15,'AMOUNT')

    y=tbl_top-hdr_bar_h
    course_title=str(row.get('course_title') or 'Course')
    is_programme=row.get('product_type')=='programme_plus' or course_title.startswith('Programme+')
    title_lines=simpleSplit(course_title,'Helvetica-Bold',10.5,w-220) or [course_title]
    item_row_h=max(44,len(title_lines)*14+24)
    pdf.setFillColor(colors.white)
    pdf.setStrokeColor(border_col)
    pdf.rect(40,y-item_row_h,w-80,item_row_h,stroke=1,fill=1)
    iy=y-18
    pdf.setFillColor(slate_900)
    pdf.setFont('Helvetica-Bold',10.5)
    for line in title_lines:
        pdf.drawString(54,iy,line)
        iy-=14
    pdf.setFillColor(slate_500)
    pdf.setFont('Helvetica',8.5)
    pdf.drawString(54,iy,'Programme+ Add-on' if is_programme else 'Course Enrollment')
    pdf.setFillColor(slate_900)
    pdf.setFont('Helvetica',10)
    pdf.drawRightString(w-54,y-20,money(marked_paise))
    y-=item_row_h

    breakdown=[]
    if discount_paise>0:
        breakdown.append(('Discount ('+fmt_pct(discount_bps)+'%)','- '+money(discount_paise),teal))
    if tax_paise>0:
        if discount_paise>0:
            breakdown.append(('Subtotal',money(subtotal_paise),slate_600))
        breakdown.append(('GST ('+fmt_pct(tax_bps)+'%)',money(tax_paise),slate_600))

    for lbl,val,val_color in breakdown:
        row_h=28
        pdf.setFillColor(colors.white)
        pdf.setStrokeColor(border_col)
        pdf.rect(40,y-row_h,w-80,row_h,stroke=1,fill=1)
        pdf.setFillColor(slate_600)
        pdf.setFont('Helvetica',9.5)
        pdf.drawString(54,y-18,lbl)
        pdf.setFillColor(val_color)
        pdf.setFont('Helvetica',9.5)
        pdf.drawRightString(w-54,y-18,val)
        y-=row_h

    # Highlighted Total Row
    tot_h=34
    pdf.setFillColor(total_bg)
    pdf.setStrokeColor(border_col)
    pdf.rect(40,y-tot_h,w-80,tot_h,stroke=1,fill=1)
    pdf.setFillColor(teal)
    pdf.rect(40,y-tot_h,3,tot_h,stroke=0,fill=1)
    tot_label='Total' if is_demo else ('Total Paid' if status in ('paid','partially_refunded','refunded') else 'Total Payable')
    pdf.setFillColor(navy)
    pdf.setFont('Helvetica-Bold',11)
    pdf.drawString(54,y-21,tot_label)
    pdf.setFont('Helvetica-Bold',12)
    pdf.drawRightString(w-54,y-21,money(total_paise))
    y-=tot_h

    if refunded_paise>0:
        ref_h=28
        pdf.setFillColor(colors.white)
        pdf.setStrokeColor(border_col)
        pdf.rect(40,y-ref_h,w-80,ref_h,stroke=1,fill=1)
        pdf.setFillColor(slate_600)
        pdf.setFont('Helvetica',9.5)
        pdf.drawString(54,y-18,'Refunded')
        pdf.setFillColor(colors.HexColor('#b91c1c'))
        pdf.drawRightString(w-54,y-18,'- '+money(refunded_paise))
        y-=ref_h

        net_h=28
        pdf.setFillColor(colors.white)
        pdf.setStrokeColor(border_col)
        pdf.rect(40,y-net_h,w-80,net_h,stroke=1,fill=1)
        pdf.setFillColor(slate_900)
        pdf.setFont('Helvetica-Bold',9.5)
        pdf.drawString(54,y-18,'Net Paid')
        pdf.drawRightString(w-54,y-18,money(max(0,total_paise-refunded_paise)))
        y-=net_h

    # Transaction Notes Box (compatible across test and live modes — no test-mode banner)
    if is_demo:
        note_bg,note_border,note_accent,note_fg='#fffbeb','#fde68a','#d97706','#92400e'
        notes=['DEMO ONLY - NO MONEY COLLECTED','Not a tax invoice or proof of payment.','Demo completion does not grant course access.']
    else:
        note_bg,note_border,note_accent,note_fg='#f8fafc','#e2e8f0','#018a74','#334155'
        item_word='Programme+' if is_programme else 'Course'
        if status=='paid':
            access_note=f'{item_word} access has been activated following verified payment capture.'
        elif status in ('refunded','partially_refunded'):
            access_note=f'Order status: {status.replace("_"," ")}.'
        else:
            access_note=f'{item_word} access is granted after payment capture is verified.'
        tax_note=f'Includes GST @ {fmt_pct(tax_bps)}% ({money(tax_paise)}).' if tax_paise>0 else 'No GST applied to this order.'
        notes=[access_note,tax_note,'Payment reference: '+str(row.get('provider_payment_id') or 'Pending')]

    wrapped_notes=[]
    for line in notes:
        wrapped_notes.extend(simpleSplit(line,'Helvetica',9,w-116))
    notes_top=y-18
    notes_h=30+len(wrapped_notes)*14
    pdf.setFillColor(colors.HexColor(note_bg))
    pdf.setStrokeColor(colors.HexColor(note_border))
    pdf.roundRect(40,notes_top-notes_h,w-80,notes_h,6,stroke=1,fill=1)
    pdf.setFillColor(colors.HexColor(note_accent))
    pdf.rect(40,notes_top-notes_h,3,notes_h,stroke=0,fill=1)

    ny=notes_top-18
    pdf.setFont('Helvetica-Bold',8)
    pdf.drawString(54,ny,'TRANSACTION NOTES')
    ny-=15
    pdf.setFillColor(colors.HexColor(note_fg))
    pdf.setFont('Helvetica',9)
    for line in wrapped_notes:
        pdf.drawString(54,ny,line)
        ny-=14

    # Footer
    pdf.setStrokeColor(border_col)
    pdf.setLineWidth(0.75)
    pdf.line(40,74,w-40,74)
    pdf.setFillColor(slate_500)
    pdf.setFont('Helvetica',8)
    pdf.drawString(40,60,'Samagyaan Data Solutions Pvt. Ltd. · CIN: U74999TG2018PTC125732')
    pdf.drawString(40,47,'Regd. Office: PLOT NO 2, SURVEY NO. 101/A, PEERANCHERUVU, HYDERABAD')
    pdf.drawString(40,34,'GST No.: 36ABACS5983Q1ZG')
    footer_right='Demo document · Not a GST tax invoice' if is_demo else (
        'System-generated payment receipt · Includes GST' if tax_paise>0 else 'System-generated payment receipt'
    )
    pdf.drawRightString(w-40,60,footer_right)
    pdf.drawRightString(w-40,47,'AI4Impact · learn.ai4impact.in')

    pdf.showPage()
    pdf.save()
    return out.getvalue()
