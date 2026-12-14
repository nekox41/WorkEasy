<template>
  <el-dialog id="dialog" v-model="dialogVisible" title="Tips" width="90%" :close-on-press-escape="false" append-to-body top="10px">
    <template #header="{ titleId, titleClass }">
      <div class="header-left"><h4 :id="titleId" :class="titleClass">{{ system }}</h4><span id="subtitle">{{ item }}</span></div>
      <div class="header-right"><small>快捷键：空格=预览图 | C=储水信息 | ←/→ 翻页</small></div>
    </template>
    <div class="dialog-content">
      <div class="test-content">
        <el-tag :type="tagType" effect="dark" class="wk-status-tag" :style="statusStyle">测试内容（{{ tagText }}）</el-tag>
        <span v-html="content"></span>
      </div>
      <el-divider />
      <div v-if="remark"><b>备注：</b><span class="test-remark" v-html="remark"></span><el-divider /></div>
      <section v-if="requirement" class="requirement-card">
        <div class="section-heading"><el-tag type="success" effect="plain">维保检测要求</el-tag><span>来自消防维保报告检查项汇总</span></div>
        <div class="requirement-text">{{ requirement }}</div>
        <div v-if="requirementSource" class="requirement-source">方法来源：{{ requirementSource }}</div>
      </section>
      <el-divider v-if="allAttachments.length" />
      <section v-if="allAttachments.length" class="attachment-section">
        <div class="section-heading"><b>现场附件</b><el-tag size="small" effect="plain">{{ allAttachments.length }} 个文件</el-tag></div>
        <div class="attachment-grid">
          <template v-for="(attachment,index) in allAttachments" :key="attachment.url + index">
            <el-image v-if="attachment.isImage" :src="attachment.url" :preview-src-list="imageUrls" :initial-index="imageUrls.indexOf(attachment.url)" fit="contain" class="attachment-image" />
            <video v-else-if="attachment.isVideo" class="attachment-video" controls preload="metadata">
              <source :src="attachment.url" />
              当前浏览器不支持播放此视频
            </video>
            <a v-else class="attachment-file" :href="attachment.url" target="_blank" rel="noopener noreferrer">
              <el-icon><Document /></el-icon><span>{{ attachment.name || '打开附件' }}</span><el-icon><TopRight /></el-icon>
            </a>
          </template>
        </div>
      </section>

    </div>
    <template #footer>
      <div class="dialog-footer">
        <el-progress :percentage="currentPercent" color="#F3B9CA" :stroke-width="15"><span>{{ currentProgress }}页/{{ totalItem }}页</span></el-progress>
        <div class="button-group"><el-button type="primary" @click="showWaterInfo">查看储水信息</el-button><el-button type="danger" @click="dialogVisible=false">关闭</el-button></div>
      </div>
    </template>
  </el-dialog>
</template>

<script setup>
import { computed, h, onMounted, onUnmounted } from 'vue'
import { ElNotification } from 'element-plus'
import { Document, TopRight } from '@element-plus/icons-vue'
import { getWaterInfo } from '../../api/utils'
import { replaceUrl } from '../../api/util/sourceHelper'

const props = defineProps({
  system:{type:String,default:''}, item:{type:String,default:''}, content:{type:String,default:''},
  start:{type:String,default:''}, end:{type:String,default:''}, time:{type:String,default:''},
  images:{type:Array,default:()=>[]}, attachments:{type:Array,default:()=>[]}, requirement:{type:String,default:''}, requirementSource:{type:String,default:''}, totalItem:{type:Number,default:0}, currentProgress:{type:Number,default:1},
  remark:{type:String,default:''}, type:{type:String,default:''}
})
const dialogVisible = defineModel('dialogVisible',{type:Boolean,default:false})
const config = {
  '基本信息':{text:'基本信息',type:'primary'},
  '符合':{text:'符合',type:'success'},
  '不符合':{text:'不符合',type:'danger'},
  '不能检查':{text:'不能检查',type:'warning'},
  '不存在':{text:'不存在',type:'info'}
}
const tagType = computed(()=>config[props.type]?.type || 'info')
const tagText = computed(()=>config[props.type]?.text || '未定义')
const currentPercent = computed(()=>props.totalItem ? Number((props.currentProgress/props.totalItem*100).toFixed(2)) : 0)
const colors = {'符合':'#2E9E5B','不符合':'#D93A3A','不能检查':'#F08A1C','不存在':'#8A8F98'}
const statusStyle = computed(()=>{
  const color=colors[props.type]
  return color ? {'--el-tag-bg-color':color,'--el-tag-border-color':color,'--el-tag-text-color':'#fff',backgroundColor:color,borderColor:color,color:'#fff',fontSize:'16px',fontWeight:'bold'} : {fontSize:'16px'}
})
const processedImages = computed(()=>props.images.map(replaceUrl))
const allAttachments = computed(()=>[...props.attachments.map(item=>({...item,url:replaceUrl(item.url)})),...processedImages.value.map(url=>({url,name:url.split('/').pop()?.split('?')[0] || '图片附件',isImage:true}))].filter((item,index,array)=>item.url && array.findIndex(other=>other.url===item.url)===index))
const imageUrls = computed(()=>allAttachments.value.filter(item=>item.isImage).map(item=>item.url))
async function showWaterInfo() {
  const name = document.querySelector('#taskAudit > div:nth-child(6) > div > input')?.value || ''
  const list = await getWaterInfo(name)
  list.forEach(item=>ElNotification({
    title:item.name,
    message:h('div',null,item.data.map(info=>h('p',null,`${info.position}的${info.container_type_str}容量${info.capacity}m³`))),
    duration:5000
  }))
}
function handleKeyDown(event) {
  if (!dialogVisible.value) return
  if (event.key === ' ') {
    event.preventDefault()
    document.querySelector('.el-image__preview')?.click()
  } else if (event.key.toLowerCase() === 'c') showWaterInfo()
}
onMounted(()=>document.addEventListener('keydown',handleKeyDown))
onUnmounted(()=>document.removeEventListener('keydown',handleKeyDown))
</script>

<style scoped>
.dialog-content :deep(b){font-size:16px;color:#51495E}
.header-left{display:flex;flex-direction:row;align-items:flex-end}
#subtitle{margin-left:10px}
.attachment-grid{display:flex;flex-wrap:wrap;align-items:flex-start;gap:12px}
.attachment-image,.attachment-video{display:block;width:calc(25% - 9px);min-width:180px;max-width:100%;height:auto;margin:0;border-radius:6px;overflow:hidden}
.attachment-image :deep(.el-image__inner){display:block;width:100%;height:auto;object-fit:contain}
.attachment-video{max-height:280px;background:#111}

.requirement-card{padding:14px 16px;background:#F0F8F3;border:1px solid #D6EBDD;border-radius:8px}
.section-heading{display:flex;align-items:center;gap:10px;margin-bottom:10px;color:#51495E}
.section-heading>span{font-size:12px;color:#909399}
.requirement-text{white-space:pre-wrap;line-height:1.8;color:#3F4A43;font-size:14px}
.requirement-source{margin-top:7px;font-size:12px;color:#738078}
.attachment-section{margin:10px 0}
.attachment-file{display:flex;align-items:center;gap:8px;max-width:260px;padding:10px 12px;border:1px solid #E5E7EB;border-radius:7px;color:#52627A;text-decoration:none;background:#FAFBFC}
.attachment-file span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.attachment-file:hover{border-color:#A8C6EA;color:#409EFF}
.dialog-footer{display:flex;align-items:center;justify-content:space-between;width:100%}
.el-progress{flex-grow:1;margin-right:12px}
.button-group{display:flex;gap:8px}
.test-content{display:flex;flex-direction:row;align-items:flex-end;justify-content:flex-start;gap:12px}
</style>
